import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 640, height: 240 } });

declare global {
  interface Window {
    drawComparison: (step: string, frames: number) => void;
  }
}

for (const variant of ['defaults', 'override', 'reduced', 'select', 'morph']) {
  test(`Canvas parity: ${variant}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/visual/scene.html');
    await page.evaluate(async ({ variant, backend }) => {
      const core = '/dist/src/index.js', dom = '/dist/src/dom.js';
      const { Context, Select, MorphSelect, Theme, Toast, Ui, createRenderer, vec2, rect } =
        await import(core) as typeof import('../src/index.ts');
      const { DomToast, DomSelect, DomMorphSelect: NativeMorph } = await import(dom) as typeof import('../src/dom.ts');
      const art = document.querySelector('canvas')!;
      art.remove();
      art.width = 320;
      art.height = 240;
      const brush = art.getContext('2d')!;
      for (let x = 0; x < 320; x += 20) {
        brush.fillStyle = x % 40 ? '#ffba48' : '#324053';
        brush.fillRect(x, 0, 20, 240);
      }
      document.body.style.display = 'flex';
      const panes = await Promise.all([false, true].map(async native => {
        const host = document.createElement('div');
        host.style.position = 'relative';
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        host.append(canvas);
        document.body.append(host);
        const renderer = await createRenderer(canvas, backend === 'webgpu' ? 'webgpu' : 'webgl2');
        const theme = new Theme();
        theme.reduceMotion = variant === 'reduced';
        const ctx = new Context(theme);
        ctx.glyphs = renderer.text;
        const options = variant === 'override' ? { placement: 'bottom' as const, duration: 0, maxVisible: 1 } : undefined;
        const toast = native && variant !== 'select' ? new DomToast(host, options) : new Toast(options);
        const names = ['Photo', 'Stripes', 'Dark', 'Light'];
        const select = variant === 'morph'
          ? native ? new NativeMorph(host, 'Backdrop', names, () => {}, 2, {width:124}) : new MorphSelect(names, 2, {width:124})
          : native && variant === 'select' ? new DomSelect(host, 'Backdrop', names, () => {}) : new Select(names);
        return { renderer, ctx, toast, select };
      }));
      let time = 0;
      window.drawComparison = (step, frames) => {
        for (const { toast, select, ctx } of panes) {
          if (step === 'show') toast.show('Song link copied', { icon: 'Check', dismissible: false });
          if (step === 'replace') toast.show('Play a song first, then add a lyrics file for it.', { icon: 'Warning', dismissible: false });
          if (step === 'dismiss') toast.dismiss();
          if (!(select instanceof DomSelect) && (step === 'open' || step === 'close')) select.open = step === 'open';
          if (step === 'hover') ctx.pointerMove(vec2(160, 36));
          if (step === 'dispose' && toast instanceof DomToast) toast.dispose();
        }
        for (let i = 0; i < frames; ++i) {
          time += 1/60;
          for (const { renderer, ctx, toast, select } of panes) {
            ctx.begin(vec2(320, 240), 1, time);
            if (variant === 'select' || variant === 'morph') {
              const ui = new Ui(ctx, rect(110, 14, 190, 220));
              ui.align = 'end';
              if (select instanceof DomSelect) select.draw(ui);
              else if (select instanceof MorphSelect) ui.morphSelect(select);
              else ui.select(select);
            } else {
              const ui = new Ui(ctx, ctx.screen);
              if (toast instanceof DomToast) toast.draw(ui);
              else ui.toast(toast);
            }
            ctx.end();
            if (i === frames-1) renderer.render(art, ctx.paint, { ppp: 1 });
          }
        }
      };
    }, { variant, backend: info.project.name });

    const compare = async (step: string, frames: number) => {
      await page.evaluate(([step, frames]) => window.drawComparison(step, frames), [step, frames] as const);
      const png = await page.screenshot();
      const result = await page.evaluate(async ({data, replacing}) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        const width = image.width/2;
        const labels = Array.from(document.querySelectorAll('span')).filter(el => getComputedStyle(el).visibility === 'visible')
          .map(el => {
            const r = el.getBoundingClientRect();
            const blur = Number.parseFloat(getComputedStyle(el).filter.slice(5)) || 0;
            const pad = 1 + Math.ceil(blur);
            return { left:r.left-width-pad, right:r.right-width+pad, top:r.top-pad, bottom:r.bottom+pad };
          });
        let outside = 0, ink = 0, samples = 0;
        const diff: number[][] = [];
        for (let y = 0; y < image.height; y++) for (let x = 0; x < width; x++) {
          const a = (y*image.width+x)*4, b = a+width*4;
          const delta = Math.max(...[0,1,2].map(i => Math.abs(pixels[a+i]! - pixels[b+i]!)));
          // Canvas atlas and browser text antialiasing differ. Only glyph boxes get a mean-error budget.
          if (labels.some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) {
            ink += delta;
            samples++;
          // During overlap, the outgoing glass refracts the Canvas glyphs below it.
          } else if (delta > 2 && !(replacing && delta <= 4 && labels.some(r =>
            x >= r.left && x <= r.right && y >= r.top-4 && y <= r.bottom+4))) {
            outside++;
            if (diff.length < 10) diff.push([x,y,delta]);
          }
        }
        return { outside, mean: ink / Math.max(samples,1), labels: labels.length, diff };
      }, {data:png.toString('base64'), replacing:step === 'replace'});
      if (result.outside || result.mean > 24) await info.attach(step, { body: png, contentType: 'image/png' });
      expect(result.outside, `${step}: ${JSON.stringify(result)}`).toBe(0);
      expect(result.mean, step).toBeLessThan(24);
      return result.labels;
    };
    if (variant === 'select' || variant === 'morph') {
      await compare('closed', 2);
      await page.getByRole('button', {name:/Backdrop:/}).click();
      await compare('open', 6);
      await compare('expanded', 45);
      await expect(page.getByRole('menuitemradio')).toHaveCount(4);
      await page.mouse.click(10, 225);
      await compare('close', 5);
    } else {
      expect(await compare('show', 5)).toBe(1);
      await compare('settled', 42);
      await expect(page.getByRole('status')).toHaveText('Song link copied');
      if (variant === 'defaults') await compare('hover', 5);
      if (variant === 'override') {
        await compare('replace', 6);
        expect(await compare('wrapped', 45)).toBe(2);
      }
      await compare('dismiss', 4);
      expect(await compare('gone', 40)).toBe(0);
      await page.evaluate(() => window.drawComparison('dispose', 0));
      await expect(page.getByRole('status')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}

test('MorphSelect keeps the chosen row first and reverses the same stroke', async ({ page }, info) => {
  await page.setViewportSize({width:360, height:790});
  await page.goto(`/demo/toast-parity.html?backend=${info.project.name}`);
  const trigger = page.locator('#backdrop');
  await expect(trigger).toHaveCSS('width','124px');
  await trigger.click();
  await page.getByRole('menuitemradio', {name:'Stripes'}).click();
  await expect(trigger).toHaveCSS('width','124px');
  await trigger.press('Enter');
  const rows = page.getByRole('menuitemradio');
  await expect(rows.first()).toHaveText('Stripes');
  await expect(rows.first()).toBeFocused();
  await expect(rows.first()).toHaveAttribute('aria-checked', 'true');
  await expect(rows.first()).toHaveCSS('border-radius','16px');
  await expect(rows.last()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

import { expect, test } from '@playwright/test';

test('one transparent canvas preserves native controls, clipping and paint order', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('GL_INVALID')) errors.push(msg.text());
  });
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async name => {
    const path = '/dist/src/dom.js';
    const { createGlassLayer } = await import(path) as typeof import('../src/dom.ts');
    const source = document.querySelector('canvas')!;
    source.remove();
    source.width = 192;
    source.height = 72;
    const ctx = source.getContext('2d')!;
    ctx.fillStyle = '#ff8000';
    ctx.fillRect(0, 0, 96, 72);
    ctx.fillStyle = '#0070ff';
    ctx.fillRect(96, 0, 96, 72);
    const container = document.createElement('main');
    container.style.cssText = 'position:relative;width:384px;height:144px';
    document.body.append(container);
    const clip = document.createElement('div');
    clip.style.cssText = 'overflow:hidden;position:absolute;left:20px;top:20px;width:92px;height:100px';
    container.append(clip);
    const button = document.createElement('button');
    button.textContent = 'Play';
    button.style.cssText = 'width:164px;height:100px;background:lime';
    button.setAttribute('data-web-glass', 'original');
    clip.append(button);
    const second = document.createElement('button');
    second.textContent = 'Next';
    second.style.cssText = 'position:absolute;left:235px;top:24px;width:108px;height:90px';
    container.append(second);
    const layer = createGlassLayer({ container, backdrop: source, backend: name === 'webgpu' ? 'webgpu' : 'webgl2' });
    const off = layer.attach(button, { interactive: true });
    layer.attach(second, { material: 'clear' });
    button.onclick = () => {
      off();
      off();
      layer.destroy();
    };
    await layer.ready;
    const canvas = container.querySelector('canvas')!;
    const read = new OffscreenCanvas(384, 144).getContext('2d')!;
    read.drawImage(canvas, 0, 0);
    const pixel = (x: number) => [...read.getImageData(x, 70, 1, 1).data];
    return {
      mode: layer.mode, count: container.querySelectorAll('canvas').length,
      hit: document.elementFromPoint(68, 70) === button, pointer: getComputedStyle(canvas).pointerEvents,
      left: pixel(68), outside: pixel(139), right: pixel(285),
    };
  }, info.project.name);
  expect(result.mode).toBe(info.project.name);
  expect(result.count).toBe(1);
  expect(result.hit).toBe(true);
  expect(result.pointer).toBe('none');
  expect(result.left[3]).toBe(255);
  expect(result.left[0]).toBeGreaterThan(result.left[2]!);
  expect(result.right[2]).toBeGreaterThan(result.right[0]!);
  expect(result.outside).toEqual([0, 0, 0, 0]);
  const play = page.getByRole('button', { name: 'Play' });
  await play.focus();
  await play.press('Enter');
  await expect(play).toBeFocused();
  await expect(play).toHaveAttribute('data-web-glass', 'original');
  await expect(play).toHaveCSS('background-color', 'rgb(0, 255, 0)');
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('standalone lenses preserve caller styles and release only their own filters', async ({ page }) => {
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async () => {
    const path = '/dist/src/dom.js';
    const { Lenses } = await import(path) as typeof import('../src/dom.ts');
    const materialPath = '/dist/src/material.js';
    const { Corner, Material } = await import(materialPath) as typeof import('../src/material.ts');
    const button = document.createElement('button');
    button.style.cssText = 'background:red;backdrop-filter:blur(4px)';
    document.body.append(button);
    const original = button.outerHTML;
    const styles = document.head.innerHTML;
    const lenses = new Lenses();
    const other = new Lenses();
    const count = () => document.querySelectorAll('filter').length;
    const invalid = [0, -1, NaN, Infinity, 4097, 2048].map(w => lenses.lens(w, 600, 8, Material.LENS));
    const round = lenses.lens(80, 40, Corner.circular(10), Material.LENS);
    const continuous = lenses.lens(80, 40, 10, Material.LENS);
    const capsule = lenses.lens(80, 40, Corner.CAPSULE, Material.LENS);
    const independent = other.lens(80, 40, Corner.CAPSULE, Material.LENS);
    const maps = new Set([...document.querySelectorAll('feImage')].map(node => node.getAttribute('href')));
    lenses.sweep();
    const shared = lenses.lens(79.5, 40, Corner.radius(10), Material.LENS);
    lenses.sweep();
    const retained = count();
    lenses.lens(90, 40, 10, Material.LENS);
    lenses.dispose();
    lenses.dispose();
    const isolated = count() === 1 && !!document.getElementById(independent.slice(5, -1));
    other.dispose();
    return { invalid, distinct: new Set([round, continuous, capsule, independent]).size,
      maps: maps.size, shared: shared === continuous, retained, isolated, remaining: count(),
      untouched: button.outerHTML === original && document.head.innerHTML === styles };
  });
  expect(result).toEqual({ invalid: Array(6).fill(''), distinct: 4, maps: 3, shared: true,
    retained: 2, isolated: true, remaining: 0, untouched: true });
});

test('native fallback shares lenses and releases them on resize and detach', async ({ page }, info) => {
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async backend => {
    const path = '/dist/src/dom.js';
    const { createGlassLayer } = await import(path) as typeof import('../src/dom.ts');
    document.querySelector('canvas')!.remove();
    const layer = createGlassLayer({ backend });
    const buttons = [0, 1].map(() => {
      const el = document.createElement('button');
      el.style.cssText = 'width:80px;height:44px';
      document.body.append(el);
      layer.attach(el);
      return el;
    });
    await layer.ready;
    const count = () => document.querySelectorAll('filter').length;
    const before = count();
    const filter = getComputedStyle(buttons[0]!).backdropFilter;
    buttons[0]!.style.width = '110px';
    layer.invalidate();
    await new Promise(requestAnimationFrame);
    const resized = count();
    layer.detach(buttons[1]!);
    await new Promise(requestAnimationFrame);
    const remaining = count();
    layer.destroy();
    return { before, filter, resized, remaining, after: count() };
  }, info.project.name === 'webgpu' ? 'svg' as const : 'css' as const);
  expect(result.filter).toContain('blur(');
  if (info.project.name === 'webgpu') {
    expect(result.filter).toContain('url(');
    expect([result.before, result.resized, result.remaining]).toEqual([1, 2, 1]);
  } else expect(result.filter).not.toContain('url(');
  expect(result.after).toBe(0);
});

test('captures a smaller WebGL source at draw time, sleeps at rest and falls back on loss', async ({ page }, info) => {
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async name => {
    const path = '/dist/src/dom.js';
    const { createGlassLayer } = await import(path) as typeof import('../src/dom.ts');
    const source = document.querySelector('canvas')!;
    source.remove();
    source.width = 96;
    source.height = 36;
    const bg = source.getContext('webgl')!;
    const control = document.createElement('button');
    control.style.cssText = 'width:120px;height:90px;border-radius:22px';
    document.body.append(control);
    const layer = createGlassLayer({ backdrop: source, backend: name === 'webgpu' ? 'webgpu' : 'webgl2' });
    await layer.ready;
    const initial = layer.mode;
    const detach = layer.attach(control);
    const canvas = document.querySelector('canvas')!;
    const read = new OffscreenCanvas(384, 144).getContext('2d')!;
    const tick = requestAnimationFrame.bind(window);
    let requested = 0;
    window.requestAnimationFrame = cb => { requested++; return tick(cb); };
    const sample = async () => {
      await new Promise(tick);
      read.clearRect(0, 0, 384, 144);
      read.drawImage(canvas, 0, 0);
      return Array.from(read.getImageData(50, 50, 1, 1).data);
    };
    bg.clearColor(1, 0, 0, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    layer.capture();
    bg.clearColor(0, 0, 1, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    const first = await sample();
    await new Promise(tick);
    await new Promise(tick);
    requested = 0;
    await new Promise(tick);
    await new Promise(tick);
    const idle = requested;
    layer.invalidate();
    const paused = await sample();
    bg.clearColor(0, 1, 0, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    layer.capture();
    const green = await sample();
    const loss = name === 'webgl2' ? canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context') : null;
    if (loss) {
      loss.loseContext();
      for (let i = 0; i < 30 && layer.mode === 'webgl2'; i++) await new Promise(tick);
    }
    const mode = layer.mode;
    if (loss) {
      loss.restoreContext();
      for (let i = 0; i < 60 && layer.mode !== 'webgl2'; i++) await new Promise(tick);
    }
    const restored = layer.mode;
    detach();
    layer.destroy();
    return { initial, first, paused, green, mode, restored, idle };
  }, info.project.name);
  expect(result.initial).toBe(info.project.name);
  expect(result.restored).toBe(info.project.name);
  expect(result.first[0]).toBeGreaterThan(result.first[2]!);
  expect(result.paused).toEqual(result.first);
  expect(result.green[1]).toBeGreaterThan(result.green[0]!);
  expect(result.idle).toBe(0);
  if (info.project.name === 'webgl2') expect(result.mode).toMatch(/^(css|svg)$/);
});

import { expect, test } from '@playwright/test';

test('a failed WebGPU device request falls back and keeps the last captured frame', async ({ page }) => {
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async () => {
    const path = '/dist/src/index.js';
    const { createRenderer, WebGLRenderer, Context, vec2, Glass, Material, rect } = await import(path) as typeof import('../src/index.ts');
    let requests = 0;
    Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({ requestDevice: async () => { requests++; throw Error('Unavailable'); } }) },
    });
    const canvas = document.querySelector('canvas')!;
    const renderer = await createRenderer(canvas);
    if (!(renderer instanceof WebGLRenderer)) throw Error('Expected WebGL2');
    const source = document.createElement('canvas');
    source.width = 90;
    source.height = 50;
    const bg = source.getContext('webgl')!;
    const gl = canvas.getContext('webgl2')!;
    const ctx = new Context();
    const draw = () => {
      ctx.begin(vec2(canvas.width, canvas.height), 1, 0);
      const glass = Glass.of(rect(40, 24, 80, 64), 12, Material.REGULAR);
      glass.statKey = 42;
      ctx.paint.addGlass(glass);
      ctx.end();
      renderer.render(null, ctx.paint, { ppp: 1 });
      const pixel = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    };
    bg.clearColor(1, 0, 0, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    renderer.capture(source);
    const measured = new Promise<void>(resolve => { renderer.onMeasured = resolve; });
    const initial = draw();
    bg.clearColor(0, 0, 0, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    await measured;
    const stats = renderer.takeStats();
    canvas.width = 317;
    canvas.height = 139;
    const paused = draw();
    source.width = 128;
    bg.clearColor(0, 1, 0, 1);
    bg.clear(bg.COLOR_BUFFER_BIT);
    renderer.capture(source);
    const resumed = draw();
    renderer.destroy();
    return { requests, initial, paused, resumed, stats, error: gl.getError() };
  });
  expect(result.requests).toBe(1);
  expect(result.error).toBe(0);
  expect(result.stats[0]?.[0]).toBe(42);
  expect(result.stats[0]?.[1]).toBeCloseTo(.299, 3);
  expect(result.stats[0]?.[2]).toBeCloseTo(0, 3);
  expect(result.initial).toEqual([255, 0, 0, 255]);
  expect(result.paused).toEqual(result.initial);
  expect(result.resumed).toEqual([0, 255, 0, 255]);
});

test('overlapping glass, masks, images, icons and text agree across backends', async ({ page }) => {
  await page.goto('/visual/scene.html');
  const result = await page.evaluate(async () => {
    const path = '/dist/src/index.js';
    const { createRenderer, Context, Color, vec2, Glass, Material, rect, Picture } = await import(path) as typeof import('../src/index.ts');
    const bg = new OffscreenCanvas(384, 144);
    const brush = bg.getContext('2d')!;
    const gradient = brush.createLinearGradient(0, 0, 384, 144);
    gradient.addColorStop(0, '#ff961c');
    gradient.addColorStop(1, '#006aff');
    brush.fillStyle = gradient;
    brush.fillRect(0, 0, 384, 144);
    const picture = new Picture(bg);
    const frames: Uint8ClampedArray[] = [];
    for (const backend of ['webgpu', 'webgl2'] as const) {
      const canvas = document.createElement('canvas');
      canvas.width = bg.width;
      canvas.height = bg.height;
      const renderer = await createRenderer(canvas, backend);
      const ctx = new Context();
      ctx.glyphs = renderer.text;
      ctx.begin(vec2(384, 144), 1, 0);
      const paint = ctx.paint;
      paint.image(rect(6, 8, 72, 96), 8, picture);
      paint.addGlass(Glass.of(rect(24, 12, 234, 110), 18, Material.THICK));
      paint.withMask(paint.addMask(rect(40, 24, 288, 96), 18), () => {
        paint.line(vec2(12, 60), vec2(350, 130), 3, Color.RED);
        paint.icon(vec2(64, 56), 32, 'Play', Color.WHITE);
        paint.text(vec2(94, 48), renderer.text.layout('Glass', { size: 21 }), Color.BLACK);
      });
      paint.addGlass(Glass.of(rect(196, 38, 164, 92), 22, Material.CLEAR));
      ctx.end();
      renderer.render(bg, paint, { ppp: 1 });
      if (renderer.passes() < 2) throw Error('Expected glass over glass');
      const read = new OffscreenCanvas(384, 144).getContext('2d')!;
      read.drawImage(canvas, 0, 0);
      frames.push(read.getImageData(0, 0, 384, 144).data);
      if (backend === 'webgl2' && canvas.getContext('webgl2')!.getError()) throw Error('WebGL rendering failed');
      renderer.destroy();
    }
    let sum = 0, large = 0;
    frames[0]!.forEach((value, i) => {
      const d = Math.abs(value - frames[1]![i]!);
      sum += d;
      if (d > 10) large++;
    });
    return { mean: sum / frames[0]!.length, large };
  });
  expect(result.mean).toBeLessThan(.25);
  expect(result.large).toBeLessThan(30);
});

test('overlay reuses a blurred capture until the source or output changes', async ({ page }) => {
  await page.goto('/visual/scene.html');
  const samples = await page.evaluate(async () => {
    const path = '/dist/src/index.js';
    const { WebGLRenderer, Context, vec2, Glass, Material, rect } = await import(path) as typeof import('../src/index.ts');
    const canvas = document.querySelector('canvas')!;
    canvas.width = 1281;
    const renderer = new WebGLRenderer(canvas, true);
    const gl = canvas.getContext('webgl2')!;
    const ctx = new Context();
    const source = document.createElement('canvas');
    const brush = source.getContext('2d')!;
    let copies = 0;
    const blit = gl.blitFramebuffer.bind(gl);
    gl.blitFramebuffer = (...args) => { copies++; blit(...args); };
    function fill(color: string) {
      source.width = canvas.width;
      source.height = canvas.height;
      brush.fillStyle = color;
      brush.fillRect(0, 0, source.width, source.height);
    }
    function draw(live = false, x = 64) {
      ctx.begin(vec2(canvas.width, canvas.height), 1, 0);
      ctx.paint.addGlass(Glass.of(rect(x - 48, 0, 96, canvas.height), 12, Material.THICK));
      ctx.end();
      renderer.render(live ? source : null, ctx.paint, { ppp: 1 });
      const pixel = new Uint8Array(4);
      gl.readPixels(x, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (gl.getError()) throw Error('WebGL overlay draw failed');
      return [copies, pixel[0]! > pixel[1]! ? 'red' : 'green'];
    }
    fill('red');
    renderer.capture(source);
    const results = [draw(), draw()];
    fill('lime');
    results.push(draw(true), draw());
    renderer.capture(source);
    results.push(draw());
    canvas.width += 32;
    results.push(draw(), draw(), draw(false, 1200), draw(false, 1200));
    renderer.destroy();
    return results;
  });
  expect(samples).toEqual([[1, 'red'], [1, 'red'], [1, 'green'], [2, 'red'], [3, 'green'], [4, 'green'], [4, 'green'], [5, 'green'], [5, 'green']]);
});

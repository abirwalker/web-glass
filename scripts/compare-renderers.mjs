import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const output = 'test-results/compare';
await mkdir(output, { recursive: true });
const port = 5298;
const server = spawn(process.execPath, ['scripts/serve.ts', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Demo server exited'); })]);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, height] of [[1280, 800], [1920, 1080], [3840, 2160]]) {
      const pages = [];
      for (const backend of ['webgpu', 'webgl2']) {
        const page = await browser.newPage({ viewport: { width, height } });
        pages.push(page);
        page.on('pageerror', error => { throw error; });
        page.on('console', msg => {
          if (msg.type() === 'error' || msg.text().includes('GL_INVALID')) throw Error(msg.text());
        });
        // Step the real demo at the same timestamps, without waiting for the monitor.
        await page.route('**/dist/demo/glass.js', async route => {
          const response = await route.fetch();
          const body = (await response.text()).replace('const loop = runFrames(ctx, renderer, frame);',
            'const loop = { wake() {} }; window.demo = { frame, canvas, renderer, scenes };');
          await route.fulfill({ response, body });
        });
        await page.goto('http://127.0.0.1:' + port + '/demo/glass.html?backend=' + backend);
        await page.waitForFunction(() => !!window.demo);
        const gpu = await page.evaluate(() => {
          const { renderer, canvas } = window.demo;
          if (renderer.device) return renderer.device.adapterInfo.vendor + ' ' + renderer.device.adapterInfo.architecture;
          const gl = canvas.getContext('webgl2');
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
        });
        console.log(width, height, backend, gpu);
      }
      if (width === 1280) {
        for (let scene = 1; scene <= 6; scene++) {
          const urls = [];
          for (const [i, page] of pages.entries()) {
            const url = await page.evaluate(scene => {
              const { scenes, canvas, frame } = window.demo;
              scenes.value = scene;
              frame(1000 * scene);
              return canvas.toDataURL();
            }, scene);
            urls.push(url);
            await writeFile(output + '/' + scene + (i ? '-webgl2.png' : '-webgpu.png'), Buffer.from(url.split(',')[1], 'base64'));
          }
          const result = await pages[0].evaluate(async urls => {
            const [a, b] = await Promise.all(urls.map(async url => {
              const image = new Image();
              image.src = url;
              await image.decode();
              const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
              ctx.drawImage(image, 0, 0);
              return ctx.getImageData(0, 0, image.width, image.height).data;
            }));
            let sum = 0, peak = 0, changed = 0, over3 = 0, over10 = 0;
            for (let i = 0; i < a.length; i += 4) {
              let max = 0;
              for (let j = i; j < i + 3; j++) {
                const d = Math.abs(a[j] - b[j]);
                sum += d;
                max = Math.max(max, d);
              }
              peak = Math.max(peak, max);
              if (max) changed++;
              if (max > 3) over3++;
              if (max > 10) over10++;
            }
            return { mean: sum / (a.length * .75), peak, changed, over3, over10 };
          }, urls);
          console.log('scene', scene, result);
        }
      }
      const samples = [[], []];
      for (let round = 0; round < 13; round++) {
        for (const i of round % 2 ? [1, 0] : [0, 1]) {
          const ms = await pages[i].evaluate(round => {
            const { scenes, canvas, frame } = window.demo;
            scenes.value = 1;
            const read = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
            const start = performance.now();
            for (let k = 0; k < 10; k++) frame(7000 + (round * 10 + k) * 1000 / 60);
            // Force completion once per batch through the same readback on both backends.
            read.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
            if (read.getImageData(0, 0, 1, 1).data[3] !== 255) throw Error('Empty frame');
            return (performance.now() - start) / 10;
          }, round);
          if (round >= 3) samples[i].push(ms);
        }
      }
      for (const [i, values] of samples.entries()) {
        values.sort((a,b) => a-b);
        console.log(i ? 'webgl2' : 'webgpu', 'median ms/frame', (values[4]+values[5])/2, 'range', values[0], values.at(-1));
        await pages[i].close();
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}

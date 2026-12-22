import { defineConfig } from '@playwright/test';

const port = Number(process.env.VISUAL_TEST_PORT ?? 5197);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  webServer: {
    cwd: '..',
    command: `node scripts/serve.ts ${port}`,
    url: `${baseURL}/visual/scene.html`,
  },
  projects: [{ name: 'webgpu', testIgnore: 'webgl.spec.ts' }, { name: 'webgl2' }],
  workers: 1,
  outputDir: '../test-results/visual',
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  expect: {
    toHaveScreenshot: { threshold: 0.08, maxDiffPixels: 12 },
  },
  use: {
    baseURL,
    viewport: { width: 384, height: 144 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    launchOptions: {
      args: [
        '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--use-webgpu-adapter=swiftshader', '--force-color-profile=srgb',
      ],
    },
  },
});

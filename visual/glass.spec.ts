import { expect, test as base, type Page } from '@playwright/test';
import type { Scene } from './scene.ts';

const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto('/visual/scene.html');
    await use(page);
    expect(errors).toEqual([]);
  },
});

async function capture(page: Page, scene: Scene, frame: number) {
  const on = await page.evaluate(async ({ scene, frame }) => {
    const path = '/dist/visual/scene.js';
    const fixture: typeof import('./scene.ts') = await import(path);
    return fixture.draw(scene, frame);
  }, { scene, frame });
  await expect(page).toHaveScreenshot(`${scene}-${frame}.png`);
  return on;
}

test('thick, regular and clear glass', async ({ page }) => {
  await capture(page, 'materials', 0);
});

test('switch at rest, in motion and settled', async ({ page }) => {
  expect(await capture(page, 'switch', 0)).toBe(false);
  expect(await capture(page, 'switch', 4)).toBe(true);
  expect(await capture(page, 'switch', 60)).toBe(true);
});

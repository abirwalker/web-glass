import { expect, test } from '@playwright/test';

test('DOM alert confirms destructive choice, defaults focus to cancel, and releases lens on close', async ({ page }) => {
  await page.goto('/visual/scene.html');
  await page.evaluate(async () => {
    const path = '/dist/src/dom.js';
    const { Alert } = await import(path) as typeof import('../src/dom.ts');
    const win = window as Window & typeof globalThis & { __alertResult?: number | null; __alert?: InstanceType<typeof Alert> };
    const alert = new Alert({
      icon: 'Warning',
      title: 'Remove lyrics file?',
      message: 'Remove "song.lrc" from Track? Liquid Lyrics will search again.',
      actions: [
        { label: 'Cancel', kind: 'cancel' },
        { label: 'Remove', kind: 'destructive' },
      ],
    });
    win.__alert = alert;
    win.__alertResult = undefined;
    void alert.open().then(result => { win.__alertResult = result; });
  });
  const dialog = page.locator('dialog[data-wg-alert]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('opacity', '1');
  await expect(dialog).toHaveCSS('backdrop-filter', /web-glass-lens-/);
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { __alertResult?: number | null }).__alertResult)).toBe(0);
  await expect(page.locator('filter[id^="web-glass-lens-"]')).toHaveCount(0);

  await page.evaluate(async () => {
    const path = '/dist/src/dom.js';
    const { Alert } = await import(path) as typeof import('../src/dom.ts');
    const win = window as Window & typeof globalThis & { __alertResult?: number | null };
    const alert = new Alert({
      icon: 'Warning',
      title: 'Delete item?',
      actions: [
        { label: 'Cancel', kind: 'cancel' },
        { label: 'Remove', kind: 'destructive' },
      ],
    });
    win.__alertResult = undefined;
    void alert.open().then(result => { win.__alertResult = result; });
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { __alertResult?: number | null }).__alertResult)).toBe(1);
});

test('overlays demo exercises glass styles, toast, and destructive alert', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto('/demo/overlays.html');
  await expect(page.locator('#panel')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#stage')).toHaveAttribute('data-wg-style', 'clear');
  await page.getByRole('button', { name: 'Frosted' }).click();
  await expect(page.locator('#stage')).toHaveAttribute('data-wg-style', 'frosted');
  await page.getByRole('button', { name: 'Check toast' }).click();
  await expect(page.locator('#stage [role="status"]')).toContainText('Song link copied');
  await page.getByRole('button', { name: 'Delete file' }).click();
  const dialog = page.locator('dialog[data-wg-alert]');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#status')).toContainText('Confirmed removal');
  expect(errors).toEqual([]);
});

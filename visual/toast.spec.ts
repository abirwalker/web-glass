import { expect, test } from '@playwright/test';

test('DOM toast replaces pending dismissals and releases the lens', async ({ page }) => {
  await page.goto('/visual/scene.html');
  await page.evaluate(async () => {
    const path = '/dist/src/dom.js';
    const { Toast } = await import(path) as typeof import('../src/dom.ts');
    const toast = new Toast({ placement: 'bottom', duration: 0 });
    const host = document.createElement('div');
    host.style.cssText = 'position:relative;width:280px;height:140px';
    document.body.replaceChildren(host);
    host.append(toast.element);
    Object.assign(window, { toast });
    toast.show('Copied', 'Check');
  });
  const status = page.getByRole('status');
  await expect(status).toHaveCSS('opacity', '1');
  await expect(status).toHaveCSS('backdrop-filter', /web-glass-lens-/);
  await page.evaluate(() => {
    const { toast } = window as Window & typeof globalThis & { toast: import('../src/dom.ts').Toast };
    toast.blurOnly = true;
    if (toast.element.style.backdropFilter !== 'blur(18px)' || document.querySelector('filter[id^="web-glass-lens-"]')) {
      throw Error('Blur-only mode should release the SVG lens');
    }
    toast.blurOnly = false;
    toast.dismiss();
    toast.show('A longer message that wraps <b>without markup</b>', 'Warning');
  });
  await expect(status).toContainText('<b>without markup</b>');
  await expect(status.locator('b')).toHaveCount(0);
  await expect.poll(() => status.evaluate(e => e.scrollWidth <= e.clientWidth && e.clientHeight > 42)).toBe(true);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-transparency', value: 'reduce' },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ] });
  await expect(status).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('filter[id^="web-glass-lens-"]')).toHaveCount(0);
  await page.evaluate(() => {
    const { toast } = window as Window & typeof globalThis & { toast: import('../src/dom.ts').Toast };
    toast.dismiss();
    if (!toast.element.hidden) throw Error('Reduced motion should dismiss immediately');
    toast.show('Ready');
    toast.dispose();
  });
  await expect(page.locator('filter[id^="web-glass-lens-"]')).toHaveCount(0);
  await expect(status).toHaveCount(0);
});

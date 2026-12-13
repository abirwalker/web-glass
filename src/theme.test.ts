import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from './color.ts';
import { Surface, Theme } from './theme.ts';

test('the tint past the default runs from 0 to 1, and reduced transparency is fully tinted', () => {
  const theme = new Theme();
  assert.equal(theme.tintAboveDefault(), 0);
  theme.glassTint = 1;
  assert.equal(theme.tintAboveDefault(), 1);
  theme.glassTint = 0;
  assert.equal(theme.tintAboveDefault(), 0);
  theme.reduceTransparency = true;
  assert.equal(theme.tintAboveDefault(), 1);
  assert.equal(theme.tabBlobVeil(), 1);
});

test('surfaces mix their colors from light to dark', () => {
  assert.ok(Surface.content(false).textColor().equals(Color.gray(0.04)));
  assert.equal(Surface.content(true).darkness(), 1);
  const half = Surface.glass(0.5);
  assert.ok(half.isGlass && !Surface.content(true).isGlass);
  assert.ok(half.fillColor().equals(Color.black(0.085).lerp(Color.white(0.13), 0.5)));
});

test('each theme has its own materials to change', () => {
  const a = new Theme();
  const b = new Theme();
  a.regular = { ...a.regular, blur: 20 };
  assert.equal(b.regular.blur, 4.2);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Adapter, newKey } from './adapt.ts';
import { rect } from './geometry.ts';
import { Glass, Material } from './material.ts';
import { Theme } from './theme.ts';

const theme = new Theme();
const frames = (a: Adapter, key: number, n: number, adaptive = true) => {
  let b = a.backdrop(key, adaptive);
  for (let i = 0; i < n; i++) {
    a.begin(theme, 1 / 60);
    b = a.backdrop(key, adaptive);
  }
  return b;
};

test('the first measurement is adopted at once', () => {
  const a = new Adapter();
  const key = newKey();
  a.begin(theme, 1 / 60);
  assert.equal(a.backdrop(key, true).darkness, 0);
  assert.equal(a.apply([[key, 0.1, 0]]), true);
  a.begin(theme, 1 / 60);
  assert.equal(a.backdrop(key, true).darkness, 1, 'no fade on the first measurement');
});

test('the glass follows the brightness through the band, eased', () => {
  const a = new Adapter();
  const key = newKey();
  a.begin(theme, 1 / 60);
  a.backdrop(key, true);
  a.apply([[key, 0.9, 0]]);
  frames(a, key, 2);
  a.apply([[key, 0.1, 0]]);
  a.begin(theme, 1 / 60);
  const start = a.backdrop(key, true).darkness;
  assert.ok(start > 0 && start < 0.1, `it starts gently: ${start}`);
  // Even a sudden change is still on its way a tenth of a second in.
  const tenth = frames(a, key, 5).darkness;
  assert.ok(tenth > 0.2 && tenth < 0.8, `${tenth}`);
  assert.equal(frames(a, key, 90).darkness, 1);
  // Halfway through the band, halfway between light and dark glass.
  a.apply([[key, 0.37, 0]]);
  assert.ok(Math.abs(frames(a, key, 90).darkness - 0.5) < 0.01);
  a.apply([[key, 0.5, 0]]);
  assert.equal(frames(a, key, 90).darkness, 0);
});

test('large surfaces keep the theme but deepen their shadow over busy content', () => {
  const a = new Adapter();
  const key = newKey();
  a.begin(theme, 1 / 60);
  a.backdrop(key, false);
  a.apply([[key, 0.05, 0.3]]);
  const b = frames(a, key, 90, false);
  assert.deepEqual(b, { darkness: 0, shadowBoost: 1 });
});

test('prepare marks the glass for measuring', () => {
  const a = new Adapter();
  a.begin(theme, 1 / 60);
  const g = Glass.of(rect(0, 0, 10, 10), 4, Material.REGULAR);
  a.prepare(7, g, true);
  assert.equal(g.statKey, 7);
});

test('measurements for unknown keys are ignored', () => {
  const a = new Adapter();
  a.begin(theme, 1 / 60);
  assert.equal(a.apply([[123456, 0.2, 0]]), false);
});

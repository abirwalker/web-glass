import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rect, rect } from '../geometry.ts';
import { Glass, Material } from '../material.ts';
import { GlassList, type GlassSettings } from './glass-list.ts';
import { plan } from './plan.ts';

const SETTINGS: GlassSettings = { ppp: 1, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };

function planOf(...rects: Rect[]) {
  const list = new GlassList();
  // Material.CLEAR has a small shadow, so neighbours 40 points apart stay out of it.
  for (const r of rects) list.add(Glass.of(r, 8, Material.CLEAR), SETTINGS);
  return plan(list.glasses(), list.shapes(), list.glassCount, 800, 600);
}

test('glass that overlaps nothing shares the first pass', () => {
  const p = planOf(rect(0, 0, 100, 50), rect(200, 0, 100, 50), rect(0, 300, 100, 50));
  assert.deepEqual(p.passes, [{ start: 0, count: 3 }]);
  assert.deepEqual(p.order, [0, 1, 2]);
});

test('glass over earlier glass waits for the next pass and sees it', () => {
  const p = planOf(rect(0, 0, 200, 200), rect(150, 150, 100, 100), rect(500, 0, 50, 50));
  assert.deepEqual(p.passes, [{ start: 0, count: 2 }, { start: 2, count: 1 }]);
  // The far element moves up to the first pass; the overlapping one is drawn after it.
  assert.deepEqual(p.order, [0, 2, 1]);
});

test('each glass stacked on the one before gets its own pass', () => {
  const p = planOf(rect(0, 0, 300, 300), rect(50, 50, 200, 200), rect(100, 100, 100, 100));
  assert.deepEqual(p.passes.map(x => x.count), [1, 1, 1]);
  assert.deepEqual(p.order, [0, 1, 2]);
});

test('glass off screen or absent is left out', () => {
  const p = planOf(rect(2000, 0, 100, 50), rect(10, 10, 50, 50));
  assert.deepEqual(p.order, [1]);
});

test('glass inside a shadow stays in that pass, after the glass casting it', () => {
  const list = new GlassList();
  // A thick panel over a button goes to the second pass and casts a wide shadow. A small element
  // just below the panel overlaps no glass, but drawn in the first pass the shadow would cover it.
  list.add(Glass.of(rect(0, 0, 60, 60), 10, Material.CLEAR), SETTINGS);
  list.add(Glass.of(rect(40, 40, 200, 100), 20, Material.THICK), SETTINGS);
  list.add(Glass.of(rect(100, 152, 60, 20), 10, Material.CLEAR), SETTINGS);
  const p = plan(list.glasses(), list.shapes(), list.glassCount, 800, 600);
  assert.deepEqual(p.passes, [{ start: 0, count: 1 }, { start: 1, count: 2 }]);
  assert.deepEqual(p.order, [0, 1, 2]);
});

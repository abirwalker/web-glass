import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { Rect, rect } from '../geometry.ts';
import { Glass, Material } from '../material.ts';
import { Picture } from '../picture.ts';
import { PaintList } from './paint-list.ts';
import { plan } from './plan.ts';

const SETTINGS = { ppp: 1, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };

const planOf = (paint: PaintList) =>
  plan({ commands: paint.commands(), shapes: paint.shapes(), glasses: paint.glass.glasses(), glassShapes: paint.glass.shapes() }, 800, 600);

function glassOnly(...rects: Rect[]) {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  // Material.CLEAR has a small shadow, so neighbours 40 points apart stay out of it.
  for (const r of rects) paint.addGlass(Glass.of(r, 8, Material.CLEAR));
  return planOf(paint);
}

// Each pass as its runs: `g` for glass and `s` for shapes, with their indices in draw order.
function describe(p: ReturnType<typeof plan>): string[][] {
  return p.passes.map(pass => pass.runs.map(r => {
    const order = r.glass ? p.glassOrder : p.shapeOrder;
    return `${r.glass ? 'g' : 's'}${order.slice(r.start, r.start + r.count).join(',')}`;
  }));
}

test('glass that overlaps nothing shares one pass', () => {
  assert.deepEqual(describe(glassOnly(rect(0, 0, 100, 50), rect(200, 0, 100, 50), rect(0, 300, 100, 50))), [['g0,1,2']]);
});

test('glass over earlier glass waits for the next pass and sees it', () => {
  // The far element moves up to the first pass; the overlapping one is drawn after it.
  assert.deepEqual(describe(glassOnly(rect(0, 0, 200, 200), rect(150, 150, 100, 100), rect(500, 0, 50, 50))), [['g0,2'], ['g1']]);
});

test('each glass stacked on the one before gets its own pass', () => {
  assert.deepEqual(describe(glassOnly(rect(0, 0, 300, 300), rect(50, 50, 200, 200), rect(100, 100, 100, 100))), [['g0'], ['g1'], ['g2']]);
});

test('glass off screen is left out', () => {
  const p = glassOnly(rect(2000, 0, 100, 50), rect(10, 10, 50, 50));
  assert.deepEqual(p.glassOrder, [1]);
});

test('glass inside a shadow stays in that pass, after the glass casting it', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  // A thick panel over a button goes to the second pass and casts a wide shadow. A small element
  // just below the panel overlaps no glass, but drawn in the first pass the shadow would cover it.
  paint.addGlass(Glass.of(rect(0, 0, 60, 60), 10, Material.CLEAR));
  paint.addGlass(Glass.of(rect(40, 40, 200, 100), 20, Material.THICK));
  paint.addGlass(Glass.of(rect(100, 152, 60, 20), 10, Material.CLEAR));
  assert.deepEqual(describe(planOf(paint)), [['g0'], ['g1,2']]);
});

test('shapes on the backdrop come first, and glass over them sees them', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.fill(rect(0, 0, 300, 200), 20, Color.WHITE);
  paint.addGlass(Glass.of(rect(20, 20, 60, 30), 15, Material.CLEAR));
  paint.fill(rect(500, 0, 50, 50), 8, Color.RED);
  const p = planOf(paint);
  assert.deepEqual(describe(p), [['s0,1'], ['g0']]);
  assert.equal(p.passes[0]!.hasGlass, false);
});

test('a shape over glass joins its pass after it, and glass over the shape waits', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  // A slider on a panel: the panel, the track on it, the thumb over the track.
  paint.addGlass(Glass.of(rect(0, 0, 300, 200), 28, Material.THICK));
  paint.fill(rect(20, 96, 260, 8), 4, Color.BLUE);
  paint.addGlass(Glass.of(rect(100, 88, 37, 24), 12, Material.LENS));
  assert.deepEqual(describe(planOf(paint)), [['g0', 's0'], ['g1']]);
});

test('transparent shapes and shapes outside the clip are dropped', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.fill(rect(0, 0, 10, 10), 2, Color.TRANSPARENT);
  paint.clip = rect(0, 0, 100, 100);
  paint.fill(rect(200, 200, 10, 10), 2, Color.RED);
  paint.fill(rect(50, 50, 10, 10), 2, Color.RED);
  assert.equal(paint.shapeCount, 1);
});

test('a run of shapes binds one picture, and shapes without one join any run', () => {
  const a = new Picture({ width: 4, height: 4 } as unknown as HTMLCanvasElement);
  const b = new Picture({ width: 4, height: 4 } as unknown as HTMLCanvasElement);
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.fill(rect(0, 0, 50, 50), 8, Color.RED);
  paint.image(rect(60, 0, 50, 50), 8, a);
  paint.fill(rect(120, 0, 50, 50), 8, Color.RED);
  paint.image(rect(180, 0, 50, 50), 8, b);
  paint.image(rect(240, 0, 50, 50), 8, a);
  const p = planOf(paint);
  assert.deepEqual(describe(p), [['s0,1,2', 's3', 's4']]);
  assert.deepEqual(p.passes[0]!.runs.map(r => r.picture), [0, 1, 0]);
  assert.deepEqual(paint.pictures(), [a, b]);
});

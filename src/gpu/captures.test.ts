import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect } from '../geometry.ts';
import { Glass, Material } from '../material.ts';
import { captures, envelope, mipRect } from './captures.ts';
import { PaintList } from './paint-list.ts';
import { plan } from './plan.ts';

function regions(items: Glass[], pass?: number) {
  const paint = new PaintList();
  paint.begin({ ppp: 1, glassTint: .35, reduceTransparency: false, increaseContrast: false });
  for (const item of items) paint.addGlass(item);
  const glasses = paint.glass.glasses();
  const p = plan({ commands: paint.commands(), shapes: paint.shapes(), glasses, glassShapes: paint.glass.shapes() }, 3840, 2160);
  return captures(p, glasses, 3840, 2160, 1, pass === undefined ? undefined : p.passes[pass]);
}

const pane = (x: number) => Glass.of(rect(x, 42, 96, 60), 12, Material.REGULAR);

test('nearby captures merge, while distant lenses stay separate', () => {
  const ends = regions([pane(0), pane(3730)]);
  assert.equal(ends.length, 2);
  assert.ok(ends[0]![2] < 600);
  assert.equal(ends[0]![0], 0);
  assert.equal(ends[1]![2], 3840);
  assert.deepEqual(envelope(ends), [0, 0, 3840, ends[0]![3]]);
  assert.equal(regions([pane(0), pane(800), pane(400)]).length, 1);
  assert.deepEqual(regions([]), []);
});

test('stacked glass captures only its own pass, overlays cover all passes', () => {
  const items = [pane(0), pane(35), pane(3700)];
  assert.deepEqual(regions(items, 1), regions([pane(35)]));
  assert.deepEqual(regions(items).sort((a, b) => a[0] - b[0]), regions([pane(35), pane(3700)]));
});

test('strong refraction and shrinking expand the capture', () => {
  const lens = Glass.of(rect(1800, 42, 96, 60), 12, { ...Material.CLEAR, magnify: .3, refraction: 175 });
  const ordinary = regions([pane(1800)])[0]!;
  const wide = regions([lens])[0]!;
  assert.ok(wide[0] < ordinary[0] && wide[2] > ordinary[2]);
});

test('mip scissor tracks odd dimensions down to a single texel', () => {
  assert.deepEqual(mipRect([32, 0, 1503, 17], 5), [1, 0, 46, 1]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rect, vec2 } from '../geometry.ts';
import { Surface, Theme } from '../theme.ts';
import { Segmented, type SegmentedFrame } from './segmented.ts';

const theme = new Theme();
const surface = Surface.content(false);
// Every label measures 7 points per character, so "Regular" is 49 wide.
const measure = (label: string) => label.length * 7;
// Three equal cells of 100 from x = 0, centered at 50, 150 and 250.
const box = Rect.fromMinSize(vec2(0, 0), vec2(300, 34));
const run = (s: Segmented, frames = 90) => {
  let f: SegmentedFrame = s.frame(box, theme, surface, 1 / 60, 1);
  for (let i = 1; i < frames; i++) f = s.frame(box, theme, surface, 1 / 60, 1);
  return f;
};

test('the natural size fits the widest label in every cell, or each label with fit', () => {
  assert.deepEqual(new Segmented(['A', 'Regular', 'Clear'], 0, measure).size(), vec2((49 + 36) * 3, 34));
  assert.deepEqual(new Segmented(['A', 'Regular'], 0, measure, { fit: true }).size(), vec2(7 + 36 + 49 + 36, 34));
});

test('a tap selects the cell under it and the thumb hops through the lens', () => {
  const s = new Segmented(['Thick', 'Regular', 'Clear'], 0, measure);
  assert.equal(run(s).thumb.center().x, 50);
  s.press(260);
  s.frame(box, theme, surface, 1 / 60, 1);
  s.release(260);
  let widest = 0;
  for (let i = 0; i < 60; i++) widest = Math.max(widest, s.frame(box, theme, surface, 1 / 60, 1).thumb.width());
  assert.equal(s.selected, 2);
  assert.ok(widest > 102, `widest ${widest}`);
  const f = run(s);
  assert.equal(f.thumb.center().x, 250);
  assert.equal(f.faceColor.a, 1);
  assert.equal(f.grow, 1);
});

test('dragging the thumb picks the nearest cell on release', () => {
  const s = new Segmented(['Thick', 'Regular', 'Clear'], 0, measure);
  run(s);
  s.press(50);
  s.drag(160);
  const held = run(s, 40);
  assert.ok(held.grow > 1.1 && held.faceColor.a < 1, `${held.grow} ${held.faceColor.a}`);
  s.release(160);
  run(s);
  assert.equal(s.selected, 1);
});

test('the thumb stops a little past the last cell', () => {
  const s = new Segmented(['Thick', 'Regular', 'Clear'], 2, measure);
  run(s);
  s.press(250);
  s.drag(600);
  const x = run(s, 60).thumb.center().x;
  assert.ok(x > 250 && x <= 258, `${x}`);
});

test('arrow keys step through the options and stop at the ends', () => {
  const s = new Segmented(['Thick', 'Regular', 'Clear'], 0, measure);
  s.nudge(-1);
  run(s, 1);
  assert.equal(s.selected, 0);
  s.nudge(1);
  s.nudge(1);
  s.nudge(1);
  run(s, 1);
  assert.equal(s.selected, 2);
});

test('the lens bends less than the slider lens and has no tint of its own', () => {
  const s = new Segmented(['Thick', 'Regular', 'Clear'], 0, measure);
  run(s);
  s.press(50);
  const m = run(s, 60).glass.material;
  assert.equal(m.tint, null);
  assert.equal(m.blur, 0);
  assert.ok(Math.abs(m.refraction / (theme.lens.refraction * 0.72) - 1) < 0.01, `${m.refraction}`);
});

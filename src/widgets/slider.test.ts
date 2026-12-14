import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect } from '../geometry.ts';
import { Surface, Theme } from '../theme.ts';
import { Slider } from './slider.ts';

const theme = new Theme();
const surface = Surface.content(false);
// 300 wide from x = 100. The thumb is 37 wide at rest, so it travels from 118.5 to 381.5.
const box = rect(100, 0, 300, 32);
const settle = (s: Slider, frames = 120) => {
  let f = s.frame(box, theme, surface, 1 / 60, 1);
  for (let i = 1; i < frames; i++) f = s.frame(box, theme, surface, 1 / 60, 1);
  return f;
};

test('pressing away from the thumb moves the value to the pointer', () => {
  const s = new Slider(0);
  settle(s);
  s.press(250);
  settle(s, 1);
  assert.ok(Math.abs(s.value - 0.5) < 1e-6, `${s.value}`);
});

test('grabbing the thumb off center does not make the value jump', () => {
  const s = new Slider(0.5);
  settle(s);
  s.press(258);
  settle(s, 1);
  assert.ok(Math.abs(s.value - 0.5) < 1e-6, `${s.value}`);
  s.drag(258 + 26.3);
  settle(s, 1);
  assert.ok(Math.abs(s.value - 0.6) < 1e-6, `${s.value}`);
});

test('the thumb lifts while held and comes back to rest once released', () => {
  const s = new Slider(0.5);
  settle(s);
  s.press(250);
  const held = settle(s, 60);
  assert.ok(held.thumb.width() > 50 && held.glass.material.tint!.a < 0.01);
  s.release();
  const after = settle(s);
  assert.equal(after.thumb.width(), 37);
  assert.equal(after.glass.material.tint!.a, 1);
  assert.equal(after.moving, false);
});

test('dragging past the end pulls the thumb only a little further', () => {
  const s = new Slider(1);
  settle(s);
  s.press(381.5);
  s.drag(600);
  const f = settle(s, 60);
  assert.equal(s.value, 1);
  const center = f.thumb.center().x;
  assert.ok(center > 381.5 && center <= 391.5, `${center}`);
});

test('steps snap the value and show ticks', () => {
  const s = new Slider(0, { min: 0, max: 4, step: 1 });
  s.press(240);
  const f = settle(s, 1);
  assert.equal(s.value, 2);
  assert.equal(f.ticks.length, 5);
  s.release();
  s.nudge(1);
  s.nudge(1);
  s.nudge(1);
  settle(s, 1);
  assert.equal(s.value, 4);
});

test('the fill ends under the thumb', () => {
  const s = new Slider(0.25);
  const f = settle(s);
  assert.ok(Math.abs(f.fill.max.x - f.thumb.center().x) < 0.5);
  assert.equal(f.fillColor, theme.accent);
});

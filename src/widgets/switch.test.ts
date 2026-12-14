import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rect, vec2 } from '../geometry.ts';
import { Surface, Theme } from '../theme.ts';
import { Switch, type SwitchFrame } from './switch.ts';

const theme = new Theme();
const surface = Surface.content(false);
// The knob rests 20 from either end: at 120 when off and 140 when on.
const track = Rect.fromMinSize(vec2(100, 0), Switch.size());
const run = (s: Switch, frames = 90) => {
  let f: SwitchFrame = s.frame(track, theme, surface, 1 / 60, 1);
  for (let i = 1; i < frames; i++) f = s.frame(track, theme, surface, 1 / 60, 1);
  return f;
};
const knobX = (f: SwitchFrame) => f.thumb.center().x;

test('a click flips the switch and the knob travels home', () => {
  const s = new Switch(false);
  assert.equal(knobX(run(s)), 120);
  s.press(121);
  run(s, 2);
  s.release(121);
  const f = run(s);
  assert.equal(s.on, true);
  assert.equal(knobX(f), 140);
  assert.equal(f.onColor.a, 1);
  assert.equal(f.moving, false);
});

test('holding lifts the knob where it is', () => {
  const s = new Switch(false);
  run(s);
  s.press(120);
  const f = run(s, 40);
  assert.ok(Math.abs(knobX(f) - 120) < 0.5, `${knobX(f)}`);
  assert.ok(f.thumb.width() > 48, `${f.thumb.width()}`);
  assert.equal(s.on, false);
});

test('a drag decides by where the knob is let go', () => {
  const s = new Switch(false);
  run(s);
  s.press(120);
  s.drag(126);
  run(s, 30);
  s.release(126);
  run(s);
  assert.equal(s.on, false, 'short of the middle');
  s.press(120);
  s.drag(136);
  run(s, 30);
  s.release(136);
  run(s);
  assert.equal(s.on, true, 'past the middle');
});

test('a change passes through the lens on its way across', () => {
  const s = new Switch(false);
  run(s);
  s.toggle();
  let widest = 0;
  for (let i = 0; i < 60; i++) widest = Math.max(widest, s.frame(track, theme, surface, 1 / 60, 1).thumb.width());
  assert.equal(s.on, true);
  assert.ok(widest > 40, `widest ${widest}`);
});

test('the on color fades in with the knob', () => {
  const s = new Switch(false);
  run(s);
  s.toggle();
  const early = s.frame(track, theme, surface, 1 / 60, 1);
  for (let i = 0; i < 4; i++) s.frame(track, theme, surface, 1 / 60, 1);
  const later = s.frame(track, theme, surface, 1 / 60, 1);
  assert.ok(early.onColor.a < later.onColor.a && later.onColor.a < 1, `${early.onColor.a} ${later.onColor.a}`);
});

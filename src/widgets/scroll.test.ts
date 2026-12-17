import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAR_INSET, BAR_WIDTH, barEnds, ScrollArea } from './scroll.ts';

const DT = 1 / 60;
// Runs `n` frames from `t` seconds and returns the time after them and the last frame.
function run(area: ScrollArea, t: number, n: number) {
  let f = area.frame(DT, t, false, false);
  for (let i = 1; i < n; i++) f = area.frame(DT, (t += DT), false, false);
  return { t: t + DT, f };
}
function area() {
  const a = new ScrollArea();
  a.measure(200, 1200);
  a.frame(DT, 0, false, false);
  return a;
}

test('a flick glides on after the finger lifts, slows and stops', () => {
  const a = area();
  let t = 0.1;
  a.press(300, t);
  for (let i = 1; i <= 5; i++) a.drag(300 - i * 20, (t += DT));
  const lifted = a.offset;
  a.release(t);
  const soon = run(a, t, 6);
  assert.ok(soon.f.offset > lifted + 20, `it keeps going: ${lifted} -> ${soon.f.offset}`);
  const later = run(a, soon.t, 300);
  assert.equal(later.f.moving, false);
  assert.ok(later.f.offset > soon.f.offset && later.f.offset <= 1000);
});

test('a finger that stops before lifting does not fling', () => {
  const a = area();
  a.press(300, 0.1);
  a.drag(200, 0.2);
  a.frame(DT, 0.2, false, false);
  a.release(0.4);
  const at = a.offset;
  assert.equal(at, 100);
  assert.ok(Math.abs(run(a, 0.4, 30).f.offset - at) < 0.5);
});

test('past an end only part of the pull shows, and it springs back on release', () => {
  const a = area();
  a.press(100, 0.1);
  a.drag(300, 0.2);
  const f = a.frame(DT, 0.2, false, false);
  assert.ok(f.offset < 0 && f.offset > -46, `stretched: ${f.offset}`);
  a.release(0.5);
  assert.equal(run(a, 0.5, 120).f.offset, 0);
  assert.equal(run(a, 2.5, 120).f.moving, false, 'idle once the bar has faded');
});

test('a wheel past the end bumps it and settles at the end', () => {
  const a = area();
  a.wheel(5000, 0.1);
  let lowest = 0;
  let t = 0.1;
  for (let i = 0; i < 200; i++) lowest = Math.max(lowest, a.frame(DT, (t += DT), false, false).offset);
  assert.ok(lowest > 1000 && lowest < 1046, `${lowest}`);
  assert.equal(a.offset, 1000);
});

test('reveal scrolls just far enough to show a span', () => {
  const a = area();
  a.reveal(500, 540, 12, 0.1);
  const f = run(a, 0.1, 120).f;
  assert.equal(f.offset, 540 + 12 - 200);
  a.reveal(400, 440, 12, 3);
  assert.equal(run(a, 3, 60).f.offset, 352, 'already in view');
  a.reveal(300, 340, 12, 5);
  assert.equal(run(a, 5, 120).f.offset, 288);
});

test('the bar shows while it moves and fades after a rest', () => {
  const a = area();
  a.wheel(100, 0.1);
  assert.ok(run(a, 0.1, 30).f.bar > 0.9);
  assert.ok(run(a, 0.6, 150).f.bar < 0.01);
});

test('the bar starts below a rounded corner, clear of its curve', () => {
  assert.equal(barEnds(0), 6);
  const r = 28;
  const ends = barEnds(r);
  // Where the bar's outer edge meets the corner's circle, measured from the top.
  const x = r - BAR_INSET - BAR_WIDTH;
  assert.ok(ends > r - Math.sqrt(r * r - x * x) + 4, `${ends}`);
  assert.ok(ends < r, 'but not past the corner');
});

test('the bar widens under the pointer over a few frames, not at once', () => {
  const a = area();
  const first = a.frame(DT, 0.1, false, true).wide;
  assert.ok(first > 0 && first < 0.3, `${first}`);
  let t = 0.1;
  let f = a.frame(DT, t, false, true);
  for (let i = 0; i < 60; i++) f = a.frame(DT, (t += DT), false, true);
  assert.ok(f.wide > 0.99);
});

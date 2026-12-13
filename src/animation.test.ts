import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Spring, Spring2d, SpringRect, Tuning } from './animation.ts';
import { rect, vec2 } from './geometry.ts';

test('the first step of a spring without a value snaps', () => {
  const s = new Spring();
  assert.equal(s.step(5, Tuning.PRESS, 0.016), false);
  assert.equal(s.value, 5);
});

test('motion is the same at any frame rate', () => {
  const run = (dt: number, n: number) => {
    const s = new Spring(0);
    for (let i = 0; i < n; i++) s.step(1, Tuning.PRESS, dt);
    return s.value;
  };
  assert.ok(Math.abs(run(1 / 60, 12) - run(1 / 240, 48)) < 1e-3);
});

test('settles, and overshoots only when underdamped', () => {
  const peak = (t: Tuning) => {
    const s = new Spring(0);
    let top = 0;
    for (let i = 0; i < 400; i++) {
      s.step(1, t, 1 / 120);
      top = Math.max(top, s.value);
    }
    assert.equal(s.value, 1);
    return top;
  };
  assert.ok(peak(Tuning.PRESS) > 1.02);
  assert.ok(peak(Tuning.SNAP) <= 1.0001);
});

test('stops when the rest of the motion is invisible', () => {
  // Every frame after a spring stops would have moved it by less than its precision.
  for (const t of [Tuning.SNAP, Tuning.SMOOTH, Tuning.PRESS, Tuning.BOUNCY]) {
    const s = new Spring(0);
    let frames = 0;
    while (s.step(1, t, 1 / 60)) frames++;
    assert.ok(frames < 120, `${JSON.stringify(t)} took ${frames} frames`);
    const free = new Spring(0);
    let worst = 0;
    for (let i = 0; i < 600; i++) {
      free.stepWithin(1, t, 1 / 60, 0);
      if (i >= frames) worst = Math.max(worst, Math.abs(free.value - 1));
    }
    assert.ok(worst < Spring.PRECISION, `${JSON.stringify(t)} still moves ${worst}`);
  }
});

test('survives huge frames', () => {
  const s = new Spring(0);
  s.step(100, Tuning.BOUNCY, 5);
  assert.ok(Math.abs(s.value - 100) < 1);
});

test('a 2D spring keeps moving while either axis does', () => {
  const s = new Spring2d(vec2(0, 0));
  for (let i = 0; i < 30; i++) s.step(vec2(0, 50), Tuning.SMOOTH, 1 / 60);
  assert.equal(s.x.value, 0);
  assert.ok(s.step(vec2(0, 50), Tuning.SMOOTH, 1 / 60));
});

test('a spring rectangle moves its center and size apart and never collapses', () => {
  const r = new SpringRect(rect(0, 0, 10, 10));
  r.step(rect(100, 0, 0, 0), Tuning.SMOOTH, Tuning.SNAP, 1);
  assert.ok(r.rect().width() >= 1);
  while (r.step(rect(100, 0, 40, 20), Tuning.SMOOTH, Tuning.SNAP, 1 / 60));
  assert.ok(r.rect().equals(rect(100, 0, 40, 20)));
});

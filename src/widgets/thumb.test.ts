import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tuning } from '../animation.ts';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import { rubberBand, Thumb, ThumbFlex, thumbGlass, type ThumbFrame } from './thumb.ts';

const DT = 1 / 60;

function run(path: (t: number) => number, frames: number) {
  const theme = new Theme();
  const thumb = new Thumb();
  return Array.from({ length: frames }, (_, i) =>
    thumb.step(theme, DT, path(i * DT), tuning(0.085, 0.95), true, vec2(37, 24), vec2(50, 34)).size);
}

// The tests below are rust-glass's, ported.
test('area is conserved once lifted', () => {
  for (const s of run(t => 200 + 120 * Math.sin(t * 6), 120).slice(60)) {
    assert.ok(Math.abs((s.x * s.y) / (50 * 34) - 1) < 0.02, `${s.x} × ${s.y}`);
  }
});

test('turning around stretches and squeezes', () => {
  const w = run(t => 200 + 120 * Math.sin(t * 6), 240).slice(120).map(s => s.x);
  const max = Math.max(...w);
  const min = Math.min(...w);
  assert.ok(max > 52 && min < 48, `${min} ${max}`);
  assert.ok(max < 50 * 1.17 && min > 50 * 0.83);
});

test('the blob stretches and settles without a wobble', () => {
  const theme = new Theme();
  const thumb = new Thumb();
  const lifted = vec2(116, 82);
  let lo = lifted;
  let hi = lifted;
  let settledAt = 0;
  for (let i = 0; i < 240; i++) {
    const t = i / 60;
    // Two quick sweeps, then a stop at frame 120.
    const x = i < 120 ? 200 + 150 * Math.sin(t * 6) : 200 + 150 * Math.sin(2 * 6);
    const f = thumb.stepFlex(theme, DT, x, tuning(0.14, 0.88), true, vec2(86, 54), lifted, ThumbFlex.BLOB);
    if (i >= 30 && i < 120) {
      lo = lo.min(f.size);
      hi = hi.max(f.size);
      assert.ok(Math.abs((f.size.x * f.size.y) / (lifted.x * lifted.y) - 1) < 0.02);
    }
    if (i >= 120 && f.size.sub(lifted).length() >= 1) settledAt = i - 120;
  }
  assert.ok(hi.x - lo.x > 10, `${lo.x} ${hi.x}`);
  assert.ok(hi.x < lifted.x * 1.25 && lo.y > lifted.y * 0.8);
  assert.ok(settledAt < 24, `settled after ${settledAt} frames`);
});

test('the rubber band never exceeds its limit', () => {
  for (const d of [-1e4, -10, 0, 3, 1e5]) assert.ok(Math.abs(rubberBand(d, 12)) <= 12);
});

test('reduced motion turns off the stretch', () => {
  const theme = new Theme();
  theme.reduceMotion = true;
  const thumb = new Thumb();
  for (let i = 0; i < 120; i++) {
    const s = thumb.step(theme, DT, 200 + 120 * Math.sin(i * DT * 6), tuning(0.085, 0.95), true, vec2(37, 24), vec2(50, 34)).size;
    if (i > 40) assert.ok(Math.abs(s.x - 50) < 1e-3 && Math.abs(s.y - 34) < 1e-3, `${s.x} × ${s.y}`);
  }
});

test('the knob is solid at rest and clear once lifted', () => {
  const theme = new Theme();
  const frame = (lift: number): ThumbFrame => ({ size: vec2(40, 30), base: vec2(40, 30), lift, bend: 0, moving: false, atRest: lift === 0 });
  const rest = thumbGlass(theme, rect(0, 0, 40, 30), frame(0), Color.WHITE, 1).material;
  const up = thumbGlass(theme, rect(0, 0, 40, 30), frame(1), Color.WHITE, 1).material;
  assert.equal(rest.tint?.a, 1);
  assert.equal(rest.refraction, 0);
  assert.equal(up.tint?.a, 0);
  assert.equal(up.refraction, theme.lens.refraction);
  assert.equal(up.blur, theme.lens.blur);
});

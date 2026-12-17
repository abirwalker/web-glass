import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vec2 } from '../geometry.ts';
import { Context } from './context.ts';
import { runFrames } from './loop.ts';

// Animation frames run when the test says, at 60 per second.
let queued: ((t: number) => void)[] = [];
let clock = 0;
globalThis.requestAnimationFrame = f => queued.push(f);
globalThis.cancelAnimationFrame = () => {};
const flush = () => {
  const due = queued;
  queued = [];
  clock += 1000 / 60;
  for (const f of due) f(clock);
  return due.length;
};

function setup(draw: (ctx: Context) => void = () => {}) {
  const ctx = new Context();
  let stats: [number, number, number][] = [];
  const renderer = { takeStats: () => stats.splice(0), onMeasured: null as (() => void) | null };
  let frames = 0;
  const loop = runFrames(ctx, renderer, now => {
    frames++;
    ctx.begin(vec2(400, 300), 1, now / 1000);
    draw(ctx);
    ctx.end();
  });
  const measure = (s: [number, number, number][]) => {
    stats = s;
    renderer.onMeasured?.();
  };
  return { ctx, loop, measure, frames: () => frames };
}

test('the loop draws once, then sleeps until input', () => {
  const { ctx, loop, frames } = setup();
  for (let i = 0; i < 5; i++) flush();
  assert.equal(frames(), 1);
  ctx.pointerMove(vec2(10, 10));
  for (let i = 0; i < 5; i++) flush();
  assert.ok(frames() >= 2 && frames() <= 3, `${frames()} frames`);
  loop.stop();
});

test('an animation keeps it drawing, and a measurement that changes nothing does not wake it', () => {
  let left = 10;
  const { ctx, loop, measure, frames } = setup(ctx => {
    if (left-- > 0) ctx.requestRepaint();
  });
  for (let i = 0; i < 20; i++) flush();
  // Ten frames ask for another, so the eleventh is the last.
  assert.equal(frames(), 11);
  measure([]);
  assert.equal(flush(), 0);
  loop.wake();
  assert.equal(flush(), 1);
  loop.stop();
  ctx.pointerMove(vec2(1, 1));
  assert.equal(flush(), 0, 'a stopped loop stays stopped');
});

test('a frame asked for later comes after that wait', async () => {
  let asked = false;
  const { loop, frames } = setup(ctx => {
    if (!asked) ctx.requestRepaintAfter(0.03);
    asked = true;
  });
  flush();
  assert.equal(frames(), 1);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(flush(), 1);
  assert.equal(frames(), 2);
  loop.stop();
});

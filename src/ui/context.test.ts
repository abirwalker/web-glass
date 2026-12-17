import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Context, type Response } from './context.ts';

const A = rect(0, 0, 100, 40);
const B = rect(50, 0, 100, 40);
let clock = 0;
// One frame with controls A and B (B registered last, so on top where they overlap).
const frame = (ctx: Context, sense: 'click' | 'drag' = 'click') => {
  ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
  const a = ctx.interact('a', A, sense);
  ctx.focusable('a');
  const b = ctx.interact('b', B, sense);
  ctx.focusable('b');
  ctx.end();
  return { a, b };
};

test('a press and release over a control is a click, even within one frame', () => {
  const ctx = new Context();
  frame(ctx);
  ctx.pointerDown(vec2(10, 10));
  ctx.pointerUp(vec2(12, 10));
  const { a, b } = frame(ctx);
  assert.equal(a.clicked, true);
  assert.equal(b.clicked, false);
  assert.equal(frame(ctx).a.clicked, false, 'once');
});

test('the control registered last wins where they overlap', () => {
  const ctx = new Context();
  frame(ctx);
  ctx.pointerMove(vec2(70, 10));
  const { a, b } = frame(ctx);
  assert.deepEqual([a.hovered, b.hovered], [false, true]);
});

test('a drag stays with the control it started on, and a release elsewhere does not click', () => {
  const ctx = new Context();
  frame(ctx, 'drag');
  ctx.pointerDown(vec2(10, 10));
  frame(ctx, 'drag');
  ctx.pointerMove(vec2(120, 10));
  let r: { a: Response; b: Response } = frame(ctx, 'drag');
  assert.equal(r.a.held, true);
  assert.equal(r.b.hovered, false, 'nothing else hovers while one is held');
  assert.deepEqual(r.a.delta, vec2(110, 0));
  ctx.pointerUp(vec2(300, 300));
  r = frame(ctx, 'drag');
  assert.deepEqual([r.a.released, r.a.clicked, r.a.held], [true, false, false]);
});

test('a cancelled pointer lets go without clicking', () => {
  const ctx = new Context();
  frame(ctx);
  ctx.pointerDown(vec2(10, 10));
  frame(ctx);
  ctx.pointerCancel();
  const { a } = frame(ctx);
  assert.deepEqual([a.held, a.clicked], [false, false]);
});

test('Tab moves focus in order, Enter clicks the focused control, and a press elsewhere clears it', () => {
  const ctx = new Context();
  frame(ctx);
  ctx.keyDown('Tab');
  let r = frame(ctx);
  assert.equal(r.a.focused, true);
  assert.equal(ctx.showsFocus('a'), true);
  ctx.keyDown('Tab');
  ctx.keyDown('Enter');
  r = frame(ctx);
  assert.deepEqual([r.b.focused, r.b.clicked, r.a.clicked], [true, true, false]);
  ctx.keyDown('Tab', true);
  assert.equal(frame(ctx).a.focused, true, 'Shift+Tab goes back');
  ctx.pointerDown(vec2(500, 500));
  ctx.pointerUp(vec2(500, 500));
  r = frame(ctx);
  assert.deepEqual([r.a.focused, r.b.focused], [false, false]);
});

test('keys the context does not use are left to the page', () => {
  const ctx = new Context();
  assert.equal(ctx.keyDown('a'), false);
  assert.equal(ctx.keyDown(' '), true);
});

test('focus goes away with its control', () => {
  const ctx = new Context();
  frame(ctx);
  ctx.keyDown('Tab');
  frame(ctx);
  ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
  ctx.end();
  assert.equal(frame(ctx).a.focused, false);
});

test('a finger drags the scroll area over a control below it, but not one inside it', () => {
  const ctx = new Context();
  const area = rect(0, 0, 400, 300);
  const run = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const panel = ctx.interact('panel', area, 'drag');
    const scroll = ctx.scrollArea('scroll', area);
    const slider = ctx.interact('slider', rect(0, 0, 100, 40), 'drag');
    ctx.end();
    return { panel, scroll, slider };
  };
  run();
  ctx.pointerDown(vec2(200, 200), true);
  let f = run();
  assert.deepEqual([f.scroll.pressed, f.panel.pressed], [true, false]);
  ctx.pointerUp(vec2(200, 100));
  run();
  ctx.pointerDown(vec2(20, 20), true);
  f = run();
  assert.deepEqual([f.scroll.pressed, f.slider.pressed], [false, true]);
  ctx.pointerUp(vec2(20, 20));
  run();
  // A mouse leaves scrolling to the wheel and drags the panel.
  ctx.pointerDown(vec2(200, 200));
  f = run();
  assert.deepEqual([f.scroll.pressed, f.panel.pressed], [false, true]);
  ctx.pointerUp(vec2(200, 200));
  ctx.wheel(vec2(0, 50), vec2(20, 20));
  assert.equal(run().scroll.wheel.y, 50, 'the wheel over a control inside still scrolls');
});

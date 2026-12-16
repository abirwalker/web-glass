import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Slider } from '../widgets/slider.ts';
import { Switch } from '../widgets/switch.ts';
import { Context } from './context.ts';
import { Ui } from './ui.ts';

let clock = 0;
const frame = <R>(ctx: Context, f: (ui: Ui) => R, ppp = 1): R => {
  ctx.begin(vec2(800, 600), ppp, (clock += 1 / 60));
  const out = f(new Ui(ctx, rect(20, 20, 300, 500)));
  ctx.end();
  return out;
};

test('a column stacks items with the spacing, on whole pixels', () => {
  const ctx = new Context();
  const [a, b] = frame(ctx, ui => [ui.allocate(vec2(50, 10.3)), ui.allocate(vec2(50, 10))], 2);
  assert.deepEqual([a.min.y, a.max.y], [20, 30.5]);
  assert.equal(b.min.y, 40.5, `${b.min.y}`);
});

test('a centered row takes its size from the last frame and settles on the second', () => {
  const ctx = new Context();
  const run = () => frame(ctx, ui => ui.horizontal(row => [row.allocate(vec2(40, 20)), row.allocate(vec2(60, 30))] as const, 'center'));
  run();
  assert.equal(ctx.wantsRepaint(), true, 'the first frame was laid out without a size');
  const [a, b] = run();
  // 40 + 10 + 60 = 110 wide, centered in 300.
  assert.equal(a.min.x, 20 + 95);
  assert.equal(b.max.x, 20 + 95 + 110);
  assert.equal(a.min.y, 25, 'shorter items are centered in the row');
});

test('a slider follows a drag routed by the context', () => {
  const ctx = new Context();
  const s = new Slider(0);
  let r = rect(0, 0, 0, 0);
  frame(ctx, ui => {
    ui.slider(s);
    r = ui.used();
  });
  ctx.pointerDown(vec2(r.min.x + 18, r.center().y));
  frame(ctx, ui => ui.slider(s));
  ctx.pointerMove(vec2(r.max.x - 18, r.center().y));
  const changed = frame(ctx, ui => ui.slider(s));
  assert.equal(changed, true);
  assert.ok(s.value > 0.99, `${s.value}`);
});

test('a switch flips with Space once Tab focuses it', () => {
  const ctx = new Context();
  const sw = new Switch(false);
  frame(ctx, ui => ui.switch(sw));
  ctx.keyDown('Tab');
  frame(ctx, ui => ui.switch(sw));
  ctx.keyDown(' ');
  assert.equal(frame(ctx, ui => ui.switch(sw)), true);
  assert.equal(sw.on, true);
});

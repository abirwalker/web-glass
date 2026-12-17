import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Stepper } from './stepper.ts';

function fixture() {
  const ctx = new Context();
  const control = new Stepper(5, { min: 3, max: 9, step: 2, text: n => n + ' lines' });
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: n => { nodes = n; } };
  let now = 0;
  const frame = (dt = 0.016) => {
    ctx.begin(vec2(300, 200), 1, now += dt);
    const changed = new Ui(ctx, rect(0, 0, 300, 200)).name('Height').stepper(control);
    ctx.end();
    return changed;
  };
  frame();
  return { ctx, control, frame, nodes: () => nodes };
}

test('fractional steps stay readable and clamp at either end', () => {
  const s = new Stepper(0.2, { step: 0.1, min: 0.2, max: 0.35 });
  s.nudge(-1);
  assert.equal(s.value, 0.2);
  s.nudge(1);
  assert.equal(s.value, 0.3);
  s.nudge(1);
  assert.equal(s.value, 0.35);
  assert.throws(() => new Stepper(0, { step: 0 }), RangeError);
});

test('press steps immediately, wakes for repeat and stops at the limit', () => {
  const { ctx, control, frame } = fixture();
  ctx.pointerDown(vec2(290, 16));
  assert.equal(frame(), true);
  assert.equal(control.value, 7);
  assert.equal(control.plus.isHeld(), true);
  assert.equal(control.minus.isHeld(), false);
  assert.equal(ctx.nextRepaint(), 0);
  assert.equal(frame(0.3), false);
  assert.equal(frame(0.11), true);
  assert.equal(control.value, 9);
  assert.equal(control.plus.isHeld(), false);
  for (let i = 0; i < 100; i++) frame();
  assert.equal(ctx.nextRepaint(), Infinity);
  assert.equal(frame(1), false);
});

test('quick taps and cancelled holds leave no repeat behind', () => {
  const { ctx, control, frame } = fixture();
  const minus = vec2(300 - ctx.theme.controlHeight * 1.8, 16);
  ctx.pointerDown(minus, true);
  ctx.pointerUp(minus);
  assert.equal(frame(), true);
  assert.equal(control.value, 3);
  ctx.pointerDown(minus);
  assert.equal(frame(), false);
  ctx.pointerUp(minus);
  frame();
  ctx.pointerDown(vec2(290, 16));
  frame();
  ctx.pointerCancel();
  assert.equal(frame(1), false);
  assert.equal(control.value, 5);
});

test('one spinbutton exposes the updated value and handles keyboard and access input', () => {
  const { ctx, control, frame, nodes } = fixture();
  ctx.keyDown('Tab');
  frame();
  assert.equal(nodes().length, 1);
  const node = nodes()[0]!;
  assert.deepEqual([node.role, node.label, node.min, node.max, node.step], ['spinbutton', 'Height', 3, 9, 2]);
  for (const [key, value] of [['End', 9], ['ArrowDown', 7], ['Home', 3], ['ArrowUp', 5], ['ArrowRight', 7], ['ArrowLeft', 5]] as const) {
    ctx.keyDown(key);
    frame();
    assert.equal(control.value, value);
    assert.equal(nodes()[0]!.valueText, value + ' lines');
  }
  ctx.accessAction(node.id, { kind: 'set', value: 20 });
  frame();
  assert.equal(nodes()[0]!.value, 9);
  assert.equal(ctx.keyDown('Tab'), false);
});

test('repeat waits for the first delay, then advances at the shorter interval', () => {
  const s = new Stepper(0);
  assert.equal(s.hold(1, true, true, 0), 0.4);
  s.hold(1, false, true, 0.39);
  assert.equal(s.value, 1);
  s.hold(1, false, true, 0.4);
  assert.equal(s.value, 2);
  s.hold(1, false, true, 0.49);
  assert.equal(s.value, 3);
});

test('a disabled minus stays still and the opposite button stays idle', () => {
  const { ctx, control, frame } = fixture();
  control.value = control.min;
  ctx.pointerDown(vec2(235, 16));
  assert.equal(frame(), false);
  assert.equal(control.minus.isHeld(), false);
  assert.equal(control.plus.isHeld(), false);
  assert.equal(ctx.nextRepaint(), Infinity);
});

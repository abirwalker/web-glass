import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { DragValue } from './drag-value.ts';

function fixture(field = new DragValue(2, { min: 0, max: 10, suffix: ' px' })) {
  const ctx = new Context();
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: n => { nodes = n; } };
  let time = 0;
  function frame() {
    ctx.begin(vec2(300, 200), 1, time += 1 / 60);
    const changed = new Ui(ctx, rect(0, 0, 300, 200)).name('Width').dragValue(field);
    ctx.end();
    return changed;
  }
  frame();
  return { ctx, field, frame, node: () => nodes[0]! };
}

test('formatting does not round away fractional movement', () => {
  const f = new DragValue(-0.01, { speed: 0.01, decimals: 1, suffix: ' mm' });
  assert.equal(f.text, '0.0 mm');
  for (let i = 0; i < 11; i++) f.adjust(1);
  assert.equal(f.value, 0.1);
  assert.equal(f.text, '0.1 mm');
  f.value = NaN;
  assert.equal(f.value, 0.1);
  assert.throws(() => new DragValue(Infinity), RangeError);
  for (const opts of [{ min: 3, max: 1 }, { speed: 0 }, { decimals: 101 }, { decimals: 1.5 }]) {
    assert.throws(() => new DragValue(0, opts), RangeError);
  }
});

test('horizontal movement includes release, ignores prior hover, and reverses at the bound', () => {
  const { ctx, field, frame, node } = fixture();
  ctx.pointerMove(vec2(200, 20));
  frame();
  ctx.pointerDown(vec2(20, 10));
  assert.equal(frame(), false);
  ctx.pointerMove(vec2(22.5, 80));
  assert.equal(frame(), true);
  assert.equal(field.value, 2.25);
  assert.equal(ctx.cursor, 'ew-resize');
  ctx.pointerMove(vec2(180, 10));
  frame();
  assert.equal(field.value, 10);
  ctx.pointerUp(vec2(175, 10));
  assert.equal(frame(), true);
  assert.equal(node().valueText, '9.5 px');
  assert.equal(ctx.cursor, null);
  for (let i = 0; i < 120; i++) frame();
  assert.equal(ctx.nextRepaint(), Infinity);
});

test('a quick drag captured and released between frames stays with its origin', () => {
  const { ctx, field, frame } = fixture();
  ctx.pointerDown(vec2(55, 10));
  ctx.pointerUp(vec2(75, 10));
  ctx.pointerMove(vec2(220, 10));
  assert.equal(frame(), true);
  assert.equal(field.value, 4);
  ctx.pointerDown(vec2(75, 10));
  ctx.pointerUp(vec2(55, 10));
  assert.equal(frame(), false);
});

test('touch cancellation clears the press and later movement is ignored', () => {
  const { ctx, field, frame } = fixture();
  ctx.pointerDown(vec2(20, 12), true);
  ctx.pointerMove(vec2(15, 12));
  frame();
  assert.equal(field.value, 1.5);
  ctx.pointerCancel();
  frame();
  assert.equal(field.press.isHeld(), false);
  ctx.pointerMove(vec2(40, 12));
  assert.equal(frame(), false);
});

test('keys and accessibility update the spinbutton in the same frame', () => {
  const { ctx, frame, node } = fixture();
  ctx.keyDown('Tab');
  frame();
  const { id, label, role, step, min, max } = node();
  assert.deepEqual([label, role, step, min, max], ['Width', 'spinbutton', 0.1, 0, 10]);
  for (const [key, value] of [['ArrowRight', 2.1], ['ArrowUp', 2.2], ['ArrowLeft', 2.1], ['ArrowDown', 2], ['Home', 0], ['End', 10]] as const) {
    ctx.keyDown(key);
    assert.equal(frame(), true);
    assert.equal(node().value, value);
  }
  ctx.accessAction(id, { kind: 'set', value: -5 });
  frame();
  assert.equal(node().valueText, '0.0 px');
  assert.equal(ctx.keyDown('Tab'), false);
});

test('small representable steps survive at large values in both directions', () => {
  const field = new DragValue(1e14, { speed: 0.1 });
  field.adjust(1);
  assert.equal(field.value, 1e14 + 0.1);
  field.adjust(-1);
  assert.equal(field.value, 1e14);
  field.adjust(-1);
  assert.equal(field.value, 1e14 - 0.1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { ColorPicker } from './color-picker.ts';

function fixture() {
  const ctx = new Context();
  const picker = new ColorPicker(Color.rgb(0, 1, 0));
  let now = 0;
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: n => { nodes = n; } };
  function frame() {
    ctx.begin(vec2(640, 480), 1, now += 1 / 60);
    const changed = new Ui(ctx, rect(100, 100, 300, 300)).name('Accent').colorPicker(picker);
    ctx.end();
    return changed;
  }
  function settle() {
    for (let i = 0; i < 60; i++) frame();
  }
  frame();
  return { ctx, picker, nodes: () => nodes, frame, settle };
}

test('gray and black preserve hue, and editing preserves alpha', () => {
  const picker = new ColorPicker(Color.rgb(0, 0, 1));
  picker.color = Color.gray(0.5);
  assert.equal(picker.hue, 2 / 3);
  picker.saturation = 1;
  picker.color = Color.black(0.4);
  picker.brightness = 1;
  assert.equal(picker.hex, '#0000FF');
  assert.equal(picker.color.a, 0.4);
});

test('a tap opens the well, the pad clamps drags and outside clicks dismiss it', () => {
  const { ctx, picker, nodes, frame, settle } = fixture();
  ctx.pointerDown(vec2(120, 115), true);
  ctx.pointerUp(vec2(120, 115));
  assert.equal(frame(), false);
  settle();
  const pad = nodes().find(n => n.label === 'Saturation')!.rect;
  assert.equal(pad.width(), 212);
  assert.equal(pad.height(), 140);
  ctx.pointerDown(pad.center());
  assert.equal(frame(), true);
  assert.equal(picker.hex, '#408040');
  ctx.pointerUp(pad.min.sub(vec2(30, 30)));
  frame();
  assert.equal(picker.hex, '#FFFFFF');
  ctx.pointerDown(vec2(600, 460));
  frame();
  assert.equal(picker.popup.open, false);
});

test('keyboard entry, arrows, screen reader values and Escape restore focus', () => {
  const { ctx, nodes, frame, settle, picker } = fixture();
  const opener = nodes()[0]!;
  assert.equal(opener.label, 'Accent #00FF00');
  ctx.keyDown('Tab');
  frame();
  ctx.keyDown('Enter');
  frame();
  settle();
  const parts = nodes().filter(n => n.role === 'slider');
  assert.deepEqual(parts.map(n => n.label), ['Saturation', 'Brightness', 'Hue']);
  assert.equal(ctx.focused(), parts[0]!.id);
  ctx.keyDown('ArrowLeft');
  frame();
  assert.equal(picker.saturation, 0.99);
  ctx.keyDown('Tab');
  frame();
  assert.equal(ctx.focused(), parts[1]!.id);
  ctx.accessAction(parts[2]!.id, { kind: 'set', value: 240 });
  frame();
  assert.equal(picker.hue, 2 / 3);
  ctx.keyDown('Escape');
  frame();
  assert.equal(ctx.focused(), opener.id);
  assert.equal(picker.popup.open, false);
});

test('moving the hue while gray updates the next saturated color without reporting an RGB change', () => {
  const { ctx, nodes, frame, settle, picker } = fixture();
  picker.color = Color.WHITE;
  picker.popup.open = true;
  settle();
  const bar = nodes().find(n => n.label === 'Hue')!.rect;
  ctx.pointerDown(bar.center());
  ctx.pointerUp(bar.center());
  assert.equal(frame(), false);
  assert.equal(picker.hue, 0.5);
  picker.saturation = 1;
  assert.equal(picker.hex, '#00FFFF');
});

test('Tab leaves the popup without pulling focus back to the well', () => {
  const { ctx, frame, picker, settle } = fixture();
  ctx.keyDown('Tab');
  frame();
  ctx.keyDown('Enter');
  frame();
  settle();
  for (let i = 0; i < 3; i++) {
    ctx.keyDown('Tab');
    frame();
  }
  assert.equal(ctx.focused(), null);
  assert.equal(picker.popup.open, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { Sheet } from './sheet.ts';
import { Toast } from './toast.ts';

const SCREEN = rect(0, 0, 800, 600);

class FakeAccess implements AccessHost {
  nodes: readonly AccessNode[] = [];
  focus: string | null = null;
  byKey = false;
  update(nodes: readonly AccessNode[], focus: string | null, byKey: boolean) {
    this.nodes = nodes;
    this.focus = focus;
    this.byKey = byKey;
  }
}

function makeCtx() {
  const ctx = new Context();
  const access = new FakeAccess();
  ctx.accessHost = access;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 8, height: 18, ascent: 14 }), entry: () => null, icon: () => null };
  return { ctx, access };
}

test('a toast animates in, sleeps while waiting, and auto-dismisses on the scheduled wake', () => {
  const { ctx } = makeCtx();
  const toast = new Toast({ duration: 2 });
  let clock = 0;
  const step = (dt = 1 / 60) => {
    clock += dt;
    ctx.begin(vec2(800, 600), 1, clock);
    const ui = new Ui(ctx, rect(0, 0, 800, 600));
    ui.toast(toast);
    ctx.end();
  };

  toast.show('Saved changes', { icon: 'Check' });
  assert.equal(toast.count(), 1);
  for (let i = 0; i < 60; i++) step();
  assert.equal(ctx.wantsRepaint(), false, 'still toast stops asking for immediate frames');
  const wait = ctx.nextRepaint();
  assert.ok(wait > 0.5 && wait <= 1.2, `schedules wake for remaining time (${wait}s)`);

  // Jump past the remaining duration, as a sleeping frame loop does.
  step(wait + 0.05);
  assert.equal(toast.count(), 0, 'auto-dismisses when the timer runs out');
  assert.equal(ctx.wantsRepaint(), true, 'animates out after auto-dismiss');

  let frames = 0;
  while (ctx.wantsRepaint() && frames < 120) {
    step();
    frames++;
  }
  assert.ok(frames > 2 && frames < 60);
});

test('hovering a toast pauses its auto-dismiss timer until the pointer leaves', () => {
  const { ctx, access } = makeCtx();
  const toast = new Toast({ duration: 1 });
  let clock = 0;
  const step = (dt = 1 / 60) => {
    clock += dt;
    ctx.begin(vec2(800, 600), 1, clock);
    new Ui(ctx, rect(0, 0, 800, 600)).toast(toast);
    ctx.end();
  };

  toast.show('Exporting');
  for (let i = 0; i < 40; i++) step();
  const pill = access.nodes.find(n => n.role === 'status')!;
  ctx.pointerMove(pill.rect.center());
  step();
  step();

  // Long jump while hovered should not dismiss.
  step(5);
  assert.equal(toast.count(), 1, 'timer stays paused while hovered');

  // Move pointer away and let the remaining time elapse.
  ctx.pointerMove(vec2(5, 5));
  step();
  assert.equal(ctx.wantsRepaint(), true, 'leaving a hovered toast requests a frame to schedule its wake');
  step();
  assert.ok(ctx.nextRepaint() < Infinity, 'schedules wake after leaving hovered toast');
  step(2);
  assert.equal(toast.count(), 0, 'dismisses after pointer leaves');
});

test('a toast does not steal focus, announces with status role, and stays readable over an open modal', () => {
  const { ctx, access } = makeCtx();
  const btn = new Button('Save');
  const other = new Button('Share');
  const sheet = new Sheet({ title: 'Settings', closeButton: false });
  const inside = new Button('Apply');
  const toast = new Toast({ duration: 3 });
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    ui.button(btn);
    ui.button(other);
    ui.sheet(sheet, s => {
      s.button(inside);
    });
    ui.toast(toast);
    ctx.end();
  };

  frame();
  ctx.keyDown('Tab');
  frame();
  const saveId = access.focus!;
  assert.equal(access.nodes.find(n => n.id === saveId)?.label, 'Save');

  // Show toast while Save has focus.
  toast.show('Copied link', { icon: 'Copy' });
  frame();
  assert.equal(access.focus, saveId, 'toast does not steal focus');
  assert.equal(ctx.showsFocus(saveId), true);
  assert.ok(access.nodes.some(n => n.role === 'status' && n.label === 'Copied link'));

  // Open a modal: toast sits on the toast layer above modal, so screen readers still see it.
  sheet.open = true;
  frame();
  assert.ok(access.nodes.some(n => n.role === 'dialog' && n.label === 'Settings'));
  assert.ok(access.nodes.some(n => n.role === 'status' && n.label === 'Copied link'));
});

test('a toast action button does not enter Tab order while a modal is open', () => {
  const { ctx, access } = makeCtx();
  const sheet = new Sheet({ title: 'Edit', closeButton: false });
  const modalBtn = new Button('Apply');
  const toast = new Toast({ duration: 5 });
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    ui.sheet(sheet, s => {
      s.button(modalBtn);
    });
    ui.toast(toast);
    ctx.end();
  };

  sheet.open = true;
  toast.show('Panels reset', { action: 'Undo' });
  frame();
  assert.ok(access.nodes.some(n => n.role === 'status' && n.label === 'Panels reset'), 'status announcement remains readable');
  assert.ok(!access.nodes.some(n => n.role === 'button' && n.label === 'Undo'), 'toast button stays out of modal screen reader tree');

  const applyId = access.nodes.find(n => n.label === 'Apply')!.id;
  ctx.keyDown('Tab');
  frame();
  assert.equal(access.focus, applyId);
  ctx.keyDown('Tab');
  frame();
  assert.equal(access.focus, applyId, 'Tab wraps inside modal and never jumps to the toast Undo button');
});

test('clicking a toast action returns its id and dismisses it; maxVisible dismisses older toasts', () => {
  const { ctx, access } = makeCtx();
  const toast = new Toast({ maxVisible: 2, duration: 5 });
  let clock = 0;
  let acted: number | null = null;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const res = new Ui(ctx, rect(0, 0, 800, 600)).toast(toast);
    if (res !== null) acted = res;
    ctx.end();
  };

  const firstId = toast.show('One');
  const secondId = toast.show('Two', { action: 'Undo' });
  const thirdId = toast.show('Three');
  assert.notEqual(firstId, secondId);
  assert.notEqual(secondId, thirdId);
  assert.equal(toast.count(), 2, 'oldest toast dismissed past maxVisible');

  for (let i = 0; i < 60; i++) frame();
  const undo = access.nodes.find(n => n.role === 'button' && n.label === 'Undo')!;
  const c = undo.rect.center();
  ctx.pointerDown(c);
  frame();
  ctx.pointerUp(c);
  frame();
  assert.equal(acted, secondId);
  assert.equal(toast.count(), 1);
});

test('bottom placement stacks upward and reduced motion skips slide and scale', () => {
  const theme = new Theme();
  theme.reduceMotion = true;
  const toast = new Toast({ placement: 'bottom', duration: 5 });
  toast.show('First');
  toast.show('Second');
  const f = toast.frame(SCREEN, theme, 1, 1 / 60);
  assert.equal(f.items.length, 2);
  // Newest ('Second') sits closest to the bottom edge, 'First' sits above it.
  assert.ok(f.items[0]!.shape.min.y > f.items[1]!.shape.min.y, 'newest at bottom, older stacked upward');
  assert.equal(Math.round(f.items[0]!.shape.max.y), SCREEN.max.y - 18, 'no slide offset under reduced motion');

  const cleared = new Toast({ placement: 'top', inset: 96, duration: 5 });
  cleared.show('Below bar');
  const topFrame = cleared.frame(SCREEN, theme, 1, 1 / 60);
  assert.equal(Math.round(topFrame.items[0]!.shape.min.y), 96, 'respects custom edge inset');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GLASS_FIELD } from '../gpu/glass-list.ts';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { SplitButton } from './split-button.ts';

function fixture(width = 300, icon: 'Plus' | 'Heart' = 'Plus') {
  const ctx = new Context();
  const button = new SplitButton(icon, [
    { icon: 'Heart', label: 'Like', tint: Color.RED },
    { icon: 'Star', label: 'Save', tint: Color.BLUE },
  ]);
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: n => { nodes = n; } };
  let time = 0;
  function frame() {
    ctx.begin(vec2(width, 200), 1, time += 1 / 60);
    const result = new Ui(ctx, rect(0, 0, width, 200)).name('Actions').splitButton(button);
    ctx.end();
    return result;
  }
  function click(x: number, y = 26) {
    const point = vec2(x, y);
    ctx.pointerDown(point);
    frame();
    ctx.pointerUp(point);
    return frame();
  }
  function key(k: string) {
    ctx.keyDown(k);
    return frame();
  }
  frame();
  return { ctx, button, nodes: () => nodes, frame, click, key };
}

test('drops fuse only in transit, settle and return a single action', () => {
  const { ctx, frame, click, nodes } = fixture();
  const glass = ctx.paint.glass;
  const fuse = () => glass.glasses()[GLASS_FIELD.fuse]!;
  assert.equal(glass.shapeCount, 1);
  assert.equal(fuse(), 0);
  assert.equal(click(26), null);
  assert.equal(nodes()[0]?.expanded, true);
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    frame();
    peak = Math.max(peak, fuse());
  }
  assert.ok(peak > 10);
  assert.equal(fuse(), 0);
  assert.equal(glass.glassCount, 1);
  assert.equal(glass.shapeCount, 3);
  assert.equal(ctx.wantsRepaint(), false);
  assert.deepEqual(nodes().map(n => n.rect.center().x), [26, 90, 154]);
  assert.equal(click(154), 1);
  assert.equal(frame(), null);
  assert.equal(nodes().length, 1);
  assert.equal(click(90), null);
  for (let i = 0; i < 120; i++) frame();
  assert.equal(glass.shapeCount, 1);
  assert.equal(ctx.wantsRepaint(), false);
});

test('keyboard selection and Escape restore focus to the expanded-state button', () => {
  const { ctx, frame, key, nodes } = fixture();
  ctx.focusIn(false);
  frame();
  const opener = nodes()[0]!.id;
  key('Enter');
  assert.deepEqual(nodes().map(n => n.label), ['Actions', 'Like', 'Save']);
  key('Tab');
  assert.equal(ctx.focused(), nodes()[1]!.id);
  assert.equal(key('Escape'), null);
  assert.equal(ctx.focused(), opener);
  assert.equal(nodes()[0]?.expanded, false);
  key(' ');
  key('Tab');
  assert.equal(key('Enter'), 0);
  assert.equal(ctx.focused(), opener);
  assert.equal(nodes().length, 1);
});

test('quick reversal keeps the opener clickable and an outside press dismisses', () => {
  const { button, click, key } = fixture(300, 'Heart');
  click(26);
  click(26);
  assert.equal(button.open, false);
  click(26);
  key('Escape');
  assert.equal(button.open, false);
  click(26);
  assert.equal(click(260), null);
  assert.equal(button.open, false);
});

test('narrow rows wrap without motion and expose the correct target to assistive input', () => {
  const { ctx, click, nodes, frame } = fixture(120);
  ctx.theme.reduceMotion = true;
  ctx.theme.dark = true;
  click(26);
  assert.deepEqual(nodes().map(n => n.rect.center()), [vec2(26, 26), vec2(90, 26), vec2(26, 90)]);
  assert.equal(ctx.paint.glass.glasses()[GLASS_FIELD.fuse], 0);
  ctx.accessAction(nodes()[2]!.id, { kind: 'click' });
  assert.equal(frame(), 1);
  assert.equal(nodes().length, 1);
  assert.throws(() => new SplitButton('Plus', []), RangeError);
});

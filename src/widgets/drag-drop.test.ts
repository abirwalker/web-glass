import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { DragGroup } from './drag-drop.ts';
import { NavList } from './list.ts';

function fixture() {
  const ctx = new Context();
  let time = 0;
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: n => { nodes = n; } };
  function frame<R>(draw: (ui: Ui) => R) {
    ctx.begin(vec2(500, 300), 1, time += 1 / 60);
    const result = draw(new Ui(ctx, ctx.screen));
    ctx.end();
    return result;
  }
  return { ctx, frame, nodes: () => nodes };
}

function transfer() {
  const { ctx, frame, nodes } = fixture();
  const group = new DragGroup<number>();
  const other = new DragGroup<number>();
  const item = { value: 0, label: 'Photo', icon: 'Photo' } as const;
  function draw(block = false) {
    return frame(ui => {
      const drop = ui.dropZone(group, rect(140, 0, 120, 80), 'Album');
      const wrong = ui.dropZone(other, rect(280, 0, 100, 80), 'Trash');
      ui.dragSource(group, rect(0, 0, 100, 60), item);
      if (block) ctx.withLayer(ctx.layer('window', 'window'), () =>
        ctx.interact('overlay', rect(140, 0, 120, 80), 'hover'));
      return { drop, wrong };
    });
  }
  draw();
  return { ctx, draw, nodes, item };
}

test('a press lifts after six points and delivers once to a destination drawn first', () => {
  const { ctx, draw, item } = transfer();
  ctx.pointerMove(vec2(30, 25));
  draw();
  assert.equal(ctx.cursor, 'grab');
  ctx.pointerDown(vec2(30, 25));
  ctx.pointerMove(vec2(36, 25));
  draw();
  assert.equal(ctx.paint.glass.glassCount, 0);
  ctx.pointerMove(vec2(37, 25));
  draw();
  assert.equal(ctx.cursor, 'grabbing');
  assert.deepEqual(ctx.paint.probes()[0]?.rect, [7, 0, 107, 60]);
  ctx.pointerUp(vec2(160, 40));
  ctx.pointerMove(vec2(450, 40));
  assert.equal(draw().drop, item);
  assert.equal(draw().drop, null);
  assert.equal(ctx.paint.glass.glassCount, 0);
  assert.equal(ctx.cursor, null);
});

test('a fast drop respects group identity, higher layers and the release position', () => {
  const { ctx, draw, item } = transfer();
  function drag(x: number, block: boolean) {
    draw(block);
    ctx.pointerDown(vec2(20, 20), true);
    ctx.pointerUp(vec2(x, 20));
    return draw(block);
  }
  assert.deepEqual(drag(300, false), { drop: null, wrong: null });
  assert.equal(drag(180, true).drop, null);
  assert.equal(drag(480, false).drop, null);
  assert.equal(drag(180, false).drop, item);
});

test('Escape and pointer cancellation never deliver a drop on the later release', () => {
  for (const escape of [true, false]) {
    const { ctx, draw } = transfer();
    ctx.pointerDown(vec2(20, 20));
    draw();
    ctx.pointerMove(vec2(180, 20));
    draw();
    if (escape) ctx.keyDown('Escape');
    else ctx.pointerCancel();
    draw();
    assert.equal(ctx.paint.glass.glassCount, 0);
    ctx.pointerUp(vec2(180, 20));
    assert.equal(draw().drop, null);
  }
});

test('keyboard pickup exposes compatible destinations and restores focus on drop or Escape', () => {
  const { ctx, draw, nodes, item } = transfer();
  ctx.focusIn(false);
  draw();
  const source = ctx.focused();
  for (const key of ['Escape', 'Enter']) {
    ctx.keyDown(' ');
    draw();
    draw();
    const zone = nodes().find(n => n.label === 'Drop Photo on Album')!;
    assert.ok(zone);
    assert.equal(nodes().length, 2);
    ctx.keyDown('Tab', true);
    draw();
    assert.equal(ctx.focused(), zone.id);
    ctx.keyDown(key);
    assert.equal(draw().drop, key === 'Enter' ? item : null);
    draw();
    assert.equal(ctx.focused(), source);
    assert.equal(nodes().length, 1);
  }
});

test('clipping and overlapping destinations pick only the top visible match', () => {
  const { ctx, frame } = fixture();
  const group = new DragGroup<string>();
  const draw = () => frame(ui => {
    ui.dragSource(group, rect(0, 0, 100, 40), { value: 'a', label: 'A' });
    const box = rect(150, 0, 150, 100);
    const bottom = ui.dropZone(group, box, 'Bottom');
    ui.clip = rect(150, 0, 60, 100);
    const top = ui.dropZone(group, box, 'Top');
    return [bottom?.value, top?.value];
  });
  draw();
  ctx.pointerDown(vec2(25, 20));
  ctx.pointerUp(vec2(190, 20));
  assert.deepEqual(draw(), [undefined, 'a']);
  ctx.pointerDown(vec2(25, 20));
  ctx.pointerUp(vec2(260, 20));
  assert.deepEqual(draw(), ['a', undefined]);
});

test('dragging and Shift+arrows reorder the list while keeping the selected item', () => {
  const { ctx, frame, nodes } = fixture();
  const items = [{ icon: 'Pencil', label: 'Notes' }, { icon: 'Grid', label: 'Icons' }, { icon: 'Photo', label: 'Photo' }] as const;
  const list = new NavList(items);
  list.reorderable = true;
  ctx.theme.reduceMotion = true;
  const draw = () => frame(ui => ui.navList(list));
  draw();
  ctx.pointerDown(vec2(480, 100), true);
  draw();
  ctx.pointerMove(vec2(250, 15));
  draw();
  ctx.pointerUp(vec2(250, 15));
  draw();
  assert.deepEqual(list.items.map(i => i.label), ['Photo', 'Notes', 'Icons']);
  assert.equal(list.items[list.selected], items[0]);
  ctx.focusIn(false);
  draw();
  ctx.keyDown('Tab');
  draw();
  ctx.keyDown('ArrowDown', true);
  draw();
  assert.deepEqual(list.items.map(i => i.label), ['Notes', 'Photo', 'Icons']);
  ctx.keyDown('ArrowDown', true);
  draw();
  draw();
  assert.deepEqual(list.items, items);
  assert.equal(list.selected, 0);
  assert.equal(nodes().find(n => n.id === ctx.focused())?.label, 'Move Photo');
});

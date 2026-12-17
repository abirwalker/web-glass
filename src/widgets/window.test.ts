import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { FloatingWindow } from './window.ts';

class FakeHost implements AccessHost {
  nodes: readonly AccessNode[] = [];
  update(nodes: readonly AccessNode[]) {
    this.nodes = nodes;
  }
  find(label: string): AccessNode | undefined {
    return this.nodes.find(n => n.label === label);
  }
}

function setup(win: FloatingWindow) {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.accessHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  const inside = new Button('Inside');
  let clock = 0;
  let shown: string | undefined;
  const run = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      ctx.begin(vec2(900, 700), 1, (clock += 1 / 60));
      shown = new Ui(ctx, rect(0, 0, 900, 700)).window(win, body => {
        body.button(inside);
        return 'drawn';
      });
      ctx.end();
    }
  };
  return { ctx, host, run, shown: () => shown };
}

test('controls stay put inside a window dragged fast by its bar', () => {
  const win = new FloatingWindow('Tools', { at: vec2(100, 100), width: 300 });
  const { ctx, host, run } = setup(win);
  run(60);
  const offset = () => host.find('Inside')!.rect.min.sub(win.at);
  const start = offset();
  ctx.pointerDown(vec2(200, 120));
  run();
  for (let i = 0; i < 40; i++) {
    ctx.pointerMove(vec2(200 + 260 * Math.abs(Math.sin(i * 0.35)), 120 + i * 6));
    run();
    const o = offset();
    assert.ok(Math.abs(o.x - start.x) <= 1.01 && Math.abs(o.y - start.y) <= 1.01, `moved against the window by ${o.x - start.x}, ${o.y - start.y}`);
  }
  ctx.pointerUp(vec2(200, 354));
  run();
  assert.ok(Math.abs(win.at.y - 334) < 1, `the window followed the pointer, to y ${win.at.y}`);
});

test('a window dragged past the edge keeps its bar on screen', () => {
  const win = new FloatingWindow('Tools', { at: vec2(100, 100), width: 300 });
  const { ctx, run } = setup(win);
  run(30);
  ctx.pointerDown(vec2(200, 120));
  run();
  ctx.pointerMove(vec2(2000, -500));
  run();
  assert.equal(win.at.x, 600);
  assert.equal(win.at.y, 0);
});

test('a double click on the bar folds the window to it, and the chevron button opens it again', () => {
  const win = new FloatingWindow('Tools', { at: vec2(100, 100) });
  const { ctx, host, run, shown } = setup(win);
  run(30);
  for (let i = 0; i < 2; i++) {
    ctx.pointerDown(vec2(150, 120));
    run();
    ctx.pointerUp(vec2(150, 120));
    run();
  }
  run(60);
  assert.equal(win.folded, true);
  assert.equal(host.find('Inside'), undefined);
  assert.equal(shown(), undefined);
  ctx.accessAction(host.find('Expand')!.id, { kind: 'click' });
  run(60);
  assert.equal(win.folded, false);
  assert.ok(host.find('Inside'));
  assert.equal(shown(), 'drawn');
});

test('the close button closes a closable window, which then shrinks away and takes no input', () => {
  const win = new FloatingWindow('Tools', { at: vec2(100, 100), closable: true });
  const { ctx, host, run, shown } = setup(win);
  run(30);
  assert.equal(host.find('Tools')?.role, 'dialog');
  assert.equal(host.find('Tools')?.modal, false, 'the page around a window stays usable');
  ctx.accessAction(host.find('Close')!.id, { kind: 'click' });
  run();
  assert.equal(win.open, false);
  run(60);
  assert.equal(host.find('Inside'), undefined);
  assert.equal(host.find('Close'), undefined);
  assert.equal(host.find('Tools'), undefined);
  assert.equal(shown(), undefined);
});

test('a window opened after another comes to the front and takes the drag', () => {
  const ctx = new Context();
  const first = new FloatingWindow('First', { at: vec2(100, 100) });
  const second = new FloatingWindow('Second', { at: vec2(100, 100), open: false });
  let clock = 0;
  const run = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      ctx.begin(vec2(900, 700), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 900, 700));
      // Drawn first, so only being raised can put it above the other.
      ui.window(second, body => body.space(40));
      ui.window(first, body => body.space(40));
      ctx.end();
    }
  };
  run(30);
  second.open = true;
  run(60);
  ctx.pointerDown(vec2(200, 120));
  run();
  ctx.pointerMove(vec2(300, 220));
  run();
  ctx.pointerUp(vec2(300, 220));
  run();
  assert.deepEqual([second.at.x, second.at.y], [200, 200]);
  assert.deepEqual([first.at.x, first.at.y], [100, 100]);
});

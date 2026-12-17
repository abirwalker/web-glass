import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context, LONG_PRESS_WAIT } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { ContextMenu } from './context-menu.ts';
import { Sheet } from './sheet.ts';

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

test('right-click opens a context menu at the pointer, picks an item, and closes on click outside', () => {
  const { ctx, access } = makeCtx();
  const menu = new ContextMenu({ width: 200, label: 'Panel actions' });
  const actions: string[] = [];
  let checked = true;
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(40, 40, 300, 260), 'panel');
    const target = ctx.interact('panel', rect(40, 40, 300, 260), 'drag');
    ui.contextMenu(menu, target, m => {
      if (m.menuItem('Bring to front')) actions.push('front');
      if (m.menuItem('Pin panel', { checked })) {
        checked = !checked;
        actions.push('pin');
      }
      m.separator();
      if (m.menuItem('Reset', { destructive: true })) actions.push('reset');
    });
    ctx.end();
  };
  const click = (p: ReturnType<typeof vec2>) => {
    ctx.pointerDown(p);
    frame();
    ctx.pointerUp(p);
    frame();
  };

  frame();
  assert.equal(ctx.hasContextTargetAt(vec2(120, 120)), true);
  assert.equal(ctx.hasContextTargetAt(vec2(600, 500)), false);

  ctx.secondaryClick(vec2(120, 120));
  frame();
  assert.equal(menu.open, true);
  for (let i = 0; i < 90; i++) frame();

  const menuNode = access.nodes.find(n => n.role === 'menu')!;
  const items = access.nodes.filter(n => n.role === 'menuitem' || n.role === 'menuitemcheckbox');
  assert.equal(menuNode.label, 'Panel actions');
  assert.deepEqual(menuNode.owns, items.map(i => i.id));
  assert.deepEqual(items.map(i => [i.role, i.label, i.checked]), [
    ['menuitem', 'Bring to front', undefined],
    ['menuitemcheckbox', 'Pin panel', true],
    ['menuitem', 'Reset', undefined],
  ]);

  click(items[1]!.rect.center());
  assert.equal(menu.open, false);
  assert.deepEqual(actions, ['pin']);
  assert.equal(checked, false);
  assert.equal(access.nodes.some(n => n.role === 'menu'), false, 'menu vanishes as soon as it closes');

  // Reopen and dismiss by clicking outside, then by right-clicking outside.
  ctx.secondaryClick(vec2(150, 150));
  for (let i = 0; i < 60; i++) frame();
  assert.equal(menu.open, true);
  click(vec2(650, 500));
  assert.equal(menu.open, false);

  ctx.secondaryClick(vec2(150, 150));
  for (let i = 0; i < 60; i++) frame();
  assert.equal(menu.open, true);
  ctx.secondaryClick(vec2(650, 500));
  frame();
  assert.equal(menu.open, false, 'right-click outside closes an open context menu');
});

test('a context menu opened near any screen edge stays fully inside the viewport', () => {
  const corners = [vec2(2, 2), vec2(798, 2), vec2(2, 598), vec2(798, 598)];
  for (const at of corners) {
    const { ctx, access } = makeCtx();
    const menu = new ContextMenu({ width: 220 });
    let clock = 0;
    const frame = () => {
      ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 800, 600));
      ui.contextMenu(menu, rect(0, 0, 800, 600), m => {
        m.menuItem('First');
        m.menuItem('Second');
        m.menuItem('Third');
        m.menuItem('Fourth');
      });
      ctx.end();
    };
    frame();
    ctx.secondaryClick(at);
    for (let i = 0; i < 120; i++) frame();
    const menuNode = access.nodes.find(n => n.role === 'menu')!;
    assert.ok(menuNode.rect.min.x >= 8, `left clamped at (${at.x},${at.y}): ${menuNode.rect.min.x}`);
    assert.ok(menuNode.rect.min.y >= 8, `top clamped at (${at.x},${at.y}): ${menuNode.rect.min.y}`);
    assert.ok(menuNode.rect.max.x <= 792, `right clamped at (${at.x},${at.y}): ${menuNode.rect.max.x}`);
    assert.ok(menuNode.rect.max.y <= 592, `bottom clamped at (${at.x},${at.y}): ${menuNode.rect.max.y}`);
  }
});

test('touch long-press opens the menu after holding still, cancels on drag, and release does not click an item', () => {
  const { ctx } = makeCtx();
  const menu = new ContextMenu({ width: 200 });
  const childBtn = new Button('Child');
  let childClicks = 0;
  let itemClicks = 0;
  let clock = 0;
  const frame = (dt = 1 / 60) => {
    ctx.begin(vec2(800, 600), 1, (clock += dt));
    const panelRect = rect(40, 40, 320, 260);
    const drag = ctx.interact('panel', panelRect, 'drag');
    const ui = new Ui(ctx, rect(60, 60, 280, 220), 'panel');
    if (ui.button(childBtn)) childClicks++;
    ui.contextMenu(menu, drag, m => {
      if (m.menuItem('Action')) itemClicks++;
    });
    ctx.end();
  };

  frame();

  // Dragging cancels a touch long-press.
  ctx.pointerDown(vec2(260, 200), true);
  frame(0.1);
  assert.ok(ctx.nextRepaint() <= LONG_PRESS_WAIT, 'schedules wake for long-press');
  ctx.pointerMove(vec2(280, 200));
  frame(LONG_PRESS_WAIT);
  assert.equal(menu.open, false, 'moving past slop cancels long-press');
  ctx.pointerUp(vec2(280, 200));
  frame(0.05);

  // Touch long-press over an interactive child control yields to the child instead of opening the panel menu.
  ctx.pointerDown(vec2(90, 78), true);
  frame(0.1);
  frame(LONG_PRESS_WAIT);
  assert.equal(menu.open, false, 'child button keeps touch hold');
  ctx.pointerUp(vec2(90, 78));
  frame(0.05);
  assert.equal(childClicks, 1);

  // Holding still on the panel opens the menu, and lifting the finger does not fire the item underneath.
  ctx.pointerDown(vec2(260, 200), true);
  frame(0.02);
  assert.equal(menu.open, false);
  frame(LONG_PRESS_WAIT);
  assert.equal(menu.open, true);
  for (let i = 0; i < 60; i++) frame(1 / 60);
  ctx.pointerUp(vec2(260, 200));
  frame(0.02);
  assert.equal(menu.open, true, 'lifting finger keeps the menu open');
  assert.equal(itemClicks, 0, 'lifting finger does not activate an item');
});

test('Shift+F10 and ContextMenu key open at the focused control, arrows navigate without fighting cursor, Enter picks, Escape restores focus', () => {
  const { ctx, access } = makeCtx();
  const menu = new ContextMenu({ width: 200, label: 'Controls' });
  const first = new Button('Inside panel');
  const outside = new Button('Outside');
  const picked: string[] = [];
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    ctx.withLayer(ctx.layer('panel', 'window'), () => {
      const panelRect = rect(40, 40, 260, 220);
      const drag = ctx.interact('panel', panelRect, 'drag');
      const ui = new Ui(ctx, rect(60, 60, 220, 180), 'panel');
      ui.button(first);
      ui.contextMenu(menu, drag, m => {
        if (m.menuItem('Alpha')) picked.push('Alpha');
        if (m.menuItem('Beta')) picked.push('Beta');
        if (m.menuItem('Gamma')) picked.push('Gamma');
      });
    });
    const other = new Ui(ctx, rect(400, 40, 200, 100), 'other');
    other.button(outside);
    ctx.end();
  };

  frame();
  const insideId = access.nodes.find(n => n.label === 'Inside panel')!.id;
  const outsideId = access.nodes.find(n => n.label === 'Outside')!.id;

  // Focus the outside button (no context menu): Shift+F10 is not claimed.
  ctx.setFocus(outsideId, true);
  frame();
  assert.equal(ctx.keyDown('F10', true), false);

  // Focus the control inside the panel and park the cursor over it.
  ctx.setFocus(insideId, true);
  ctx.pointerMove(access.nodes.find(n => n.id === insideId)!.rect.center());
  frame();
  assert.equal(ctx.keyDown('F10', true), true);
  frame();
  assert.equal(menu.open, true);
  const alphaId = access.nodes.find(n => n.label === 'Alpha')!.id;
  assert.equal(access.focus, alphaId, 'keyboard open focuses the first item');
  assert.equal(access.byKey, true);

  // ArrowDown / End / Home move focus without stationary cursor overriding it.
  ctx.keyDown('ArrowDown');
  frame();
  assert.equal(access.focus, access.nodes.find(n => n.label === 'Beta')!.id);
  ctx.keyDown('End');
  frame();
  assert.equal(access.focus, access.nodes.find(n => n.label === 'Gamma')!.id);
  ctx.keyDown('Home');
  frame();
  assert.equal(access.focus, alphaId);

  // Escape closes without firing and restores focus to the opener control.
  ctx.keyDown('Escape');
  frame();
  assert.equal(menu.open, false);
  assert.deepEqual(picked, []);
  assert.equal(access.focus, insideId);
  assert.equal(access.byKey, true);

  // ContextMenu key reopens; ArrowDown + Enter picks Beta and restores focus.
  assert.equal(ctx.keyDown('ContextMenu'), true);
  frame();
  assert.equal(menu.open, true);
  ctx.keyDown('ArrowDown');
  frame();
  ctx.keyDown('Enter');
  frame();
  assert.equal(menu.open, false);
  assert.deepEqual(picked, ['Beta']);
  assert.equal(access.focus, insideId);
  assert.equal(access.byKey, true);

  // Tab out closes the open menu cleanly.
  assert.equal(ctx.keyDown('ContextMenu'), true);
  frame();
  frame();
  assert.equal(menu.open, true);
  ctx.keyDown('Tab');
  frame();
  assert.equal(menu.open, false);
});

test('overlapping panels respect layer order, switching targets closes the previous menu, and raiseLayer brings a panel forward', () => {
  const { ctx } = makeCtx();
  const menuA = new ContextMenu({ width: 180, label: 'A' });
  const menuB = new ContextMenu({ width: 180, label: 'B' });
  let clock = 0;
  let layerA = -1;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    layerA = ctx.layer('panelA', 'window');
    ctx.withLayer(layerA, () => {
      const box = rect(40, 40, 220, 220);
      const drag = ctx.interact('panelA', box, 'drag');
      new Ui(ctx, box, 'panelA').contextMenu(menuA, drag, m => {
        if (m.menuItem('Bring A front')) ctx.raiseLayer(layerA);
      });
    });
    const layerB = ctx.layer('panelB', 'window');
    ctx.withLayer(layerB, () => {
      const box = rect(140, 40, 220, 220);
      const drag = ctx.interact('panelB', box, 'drag');
      new Ui(ctx, box, 'panelB').contextMenu(menuB, drag, m => {
        m.menuItem('B action');
      });
    });
    ctx.end();
  };

  frame();
  // Panel B was created after Panel A so B is on top in the overlapping band (140..260).
  ctx.secondaryClick(vec2(180, 120));
  frame();
  assert.equal(menuB.open, true);
  assert.equal(menuA.open, false);

  // Right-clicking the visible part of Panel A closes B's menu and opens A's menu.
  frame();
  ctx.secondaryClick(vec2(80, 120));
  frame();
  assert.equal(menuB.open, false);
  assert.equal(menuA.open, true);

  // Raising Panel A makes Panel A win the overlapping band on subsequent right-clicks.
  ctx.raiseLayer(layerA);
  menuA.open = false;
  frame();
  ctx.secondaryClick(vec2(180, 120));
  frame();
  assert.equal(menuA.open, true, 'raised Panel A now receives right-clicks in the overlap');
  assert.equal(menuB.open, false);
});

test('a modal sheet blocks right-clicks behind it, and a context menu inside a sheet closes first on Escape', () => {
  const { ctx, access } = makeCtx();
  const sheet = new Sheet({ title: 'Modal', closeButton: false });
  const bgMenu = new ContextMenu({ width: 180, label: 'Background' });
  const inMenu = new ContextMenu({ width: 180, label: 'Inside' });
  const btn = new Button('Target');
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(0, 0, 800, 600));
    const bg = ctx.interact('bg', rect(0, 0, 800, 600), 'drag');
    ui.contextMenu(bgMenu, bg, m => { m.menuItem('BG'); });
    ui.sheet(sheet, s => {
      s.button(btn);
      s.contextMenu(inMenu, s.lastResponse()!, m => { m.menuItem('Sheet item'); });
    });
    ctx.end();
  };

  sheet.open = true;
  for (let i = 0; i < 60; i++) frame();

  // Right-clicking outside the sheet hits the modal scrim and must not open the background menu.
  ctx.secondaryClick(vec2(20, 20));
  frame();
  assert.equal(bgMenu.open, false);

  // Opening the context menu on the button inside the sheet via Shift+F10, then Escape closes only the menu.
  const btnId = access.nodes.find(n => n.label === 'Target')!.id;
  ctx.setFocus(btnId, true);
  frame();
  assert.equal(ctx.keyDown('F10', true), true);
  frame();
  assert.equal(inMenu.open, true);
  frame();

  ctx.keyDown('Escape');
  frame();
  assert.equal(inMenu.open, false, 'Escape closes context menu first');
  assert.equal(sheet.open, true, 'sheet stays open');
  assert.equal(access.focus, btnId, 'focus returns to target inside sheet');
});

test('screen reader accessAction activates a context menu item and drawing twice warns once via Context.claim', () => {
  const { ctx, access } = makeCtx();
  const menu = new ContextMenu({ width: 180 });
  let hits = 0;
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(0, 0, 400, 400));
    ui.contextMenu(menu, rect(0, 0, 400, 400), m => {
      if (m.menuItem('Run')) hits++;
    });
    ctx.end();
  };

  frame();
  ctx.secondaryClick(vec2(100, 100));
  frame();
  const itemId = access.nodes.find(n => n.role === 'menuitem' && n.label === 'Run')!.id;
  ctx.accessAction(itemId, { kind: 'click' });
  frame();
  assert.equal(hits, 1);
  assert.equal(menu.open, false);

  // Context.claim warns once when drawn twice in one frame.
  const warned: string[] = [];
  const orig = console.warn;
  console.warn = (...args: unknown[]) => warned.push(args.join(' '));
  try {
    for (let i = 0; i < 2; i++) {
      ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 400, 400));
      ui.contextMenu(menu, rect(0, 0, 400, 400), m => { m.menuItem('A'); });
      ui.contextMenu(menu, rect(0, 0, 400, 400), m => { m.menuItem('A'); });
      ctx.end();
    }
    assert.equal(warned.length, 1);
    assert.match(warned[0]!, /ContextMenu/);
  } finally {
    console.warn = orig;
  }
});

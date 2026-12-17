import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { Popup } from './popup.ts';
import { placeSheet, Sheet } from './sheet.ts';
import { TextField } from './text-field.ts';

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

test('a sheet animates in, settles at its measured height, and fades out to null when closed', () => {
  const theme = new Theme();
  const sheet = new Sheet({ title: 'Settings', width: 380 });
  assert.equal(sheet.frame(SCREEN, theme, 1 / 60), null, 'closed draws nothing');

  sheet.open = true;
  sheet.measure(260);
  const first = sheet.frame(SCREEN, theme, 1 / 60)!;
  assert.ok(first.shape.width() < 380, 'starts slightly scaled down');
  assert.ok(first.presence < 0.5 && first.scrim < 0.5);

  let f = first;
  for (let i = 0; i < 120; i++) f = sheet.frame(SCREEN, theme, 1 / 60)!;
  assert.ok(Math.abs(f.shape.width() - 380) < 0.5 && Math.abs(f.shape.height() - 260) < 0.5);
  assert.ok(Math.abs(f.shape.center().x - 400) < 0.5 && Math.abs(f.shape.center().y - 300) < 0.5);
  assert.ok(f.presence > 0.99 && f.show > 0.99 && !f.moving);

  sheet.close();
  let frames = 0;
  while (sheet.frame(SCREEN, theme, 1 / 60) && frames < 120) frames++;
  assert.ok(frames > 3 && frames < 60, `gone after ${frames} frames`);
  assert.equal(sheet.progress(), 0);
});

test('a bottom sheet rises from the bottom edge and stays inside the screen', () => {
  const theme = new Theme();
  const sheet = new Sheet({ placement: 'bottom', width: 460 });
  sheet.open = true;
  sheet.measure(240);
  const first = sheet.frame(SCREEN, theme, 1 / 60)!;
  const rest = placeSheet(SCREEN, vec2(460, 240), 'bottom');
  assert.ok(first.shape.min.y > rest.min.y, 'starts below its resting place');
  let f = first;
  for (let i = 0; i < 120; i++) f = sheet.frame(SCREEN, theme, 1 / 60)!;
  assert.ok(Math.abs(f.shape.max.y - (SCREEN.max.y - 12)) < 0.5);
  assert.ok(f.shape.min.x >= 12 && f.shape.max.x <= SCREEN.max.x - 12);
});

test('reduced motion skips slide and scale on a sheet', () => {
  const theme = new Theme();
  theme.reduceMotion = true;
  const sheet = new Sheet({ placement: 'bottom', width: 400 });
  sheet.open = true;
  sheet.measure(200);
  const first = sheet.frame(SCREEN, theme, 1 / 60)!;
  const rest = placeSheet(SCREEN, vec2(400, 200), 'bottom');
  assert.ok(Math.abs(first.shape.min.y - rest.min.y) < 0.5);
  assert.ok(Math.abs(first.shape.width() - rest.width()) < 0.5);
});

test('scrim click and Escape dismiss a sheet, block clicks below, and respect dismissible: false', () => {
  const { ctx } = makeCtx();
  const sheet = new Sheet({ title: 'Details', width: 320 });
  const bg = new Button('Behind');
  let bgClicks = 0;
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(bg)) bgClicks++;
    ui.sheet(sheet, s => {
      s.label('Hello');
    });
    ctx.end();
  };

  sheet.open = true;
  for (let i = 0; i < 90; i++) frame();

  // Click over the background button (20, 20): hits the scrim, closes the sheet, never clicks bg.
  ctx.pointerDown(vec2(40, 36));
  frame();
  ctx.pointerUp(vec2(40, 36));
  frame();
  assert.equal(sheet.open, false, 'scrim press closes dismissible sheet');
  assert.equal(bgClicks, 0, 'scrim blocks clicks to background');

  // Non-dismissible ignores both scrim and Escape.
  sheet.dismissible = false;
  sheet.open = true;
  for (let i = 0; i < 90; i++) frame();
  ctx.pointerDown(vec2(40, 36));
  frame();
  ctx.pointerUp(vec2(40, 36));
  frame();
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, true, 'non-dismissible stays open');
  assert.equal(bgClicks, 0);
});

test('Tab stays trapped inside an open sheet and Escape returns focus to the opener', () => {
  const { ctx, access } = makeCtx();
  const opener = new Button('Open sheet');
  const other = new Button('Other');
  const first = new Button('First');
  const second = new Button('Second');
  const sheet = new Sheet({ title: 'Edit', closeButton: false });
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(opener)) sheet.open = true;
    ui.button(other);
    ui.sheet(sheet, s => {
      s.button(first);
      s.button(second);
    });
    ctx.end();
  };

  frame();
  // Tab to the opener and press Enter.
  assert.equal(ctx.keyDown('Tab'), true);
  frame();
  const openerId = access.focus!;
  assert.ok(openerId, 'opener has focus');
  assert.equal(ctx.showsFocus(openerId), true);

  ctx.keyDown('Enter');
  frame();
  assert.equal(sheet.open, true);
  // Keyboard open lands inside the sheet and hides background controls from screen readers.
  const modalLabels = access.nodes.map(n => `${n.role}:${n.label}`);
  assert.ok(modalLabels.includes('dialog:Edit'), `missing dialog node in ${modalLabels}`);
  assert.ok(modalLabels.includes('button:First') && modalLabels.includes('button:Second'));
  assert.ok(!modalLabels.includes('button:Open sheet'), 'background controls hidden from screen readers');
  assert.ok(!modalLabels.includes('button:Other'));

  const firstId = access.nodes.find(n => n.label === 'First')!.id;
  const secondId = access.nodes.find(n => n.label === 'Second')!.id;
  assert.equal(access.focus, firstId, 'focus moved into sheet');

  // Settle past frame 1 so Escape is active.
  frame();
  assert.equal(ctx.keyDown('Tab'), true);
  frame();
  assert.equal(access.focus, secondId);

  // Tab past the last control wraps inside the modal instead of leaving to the page.
  assert.equal(ctx.keyDown('Tab'), true, 'Tab does not leave the canvas while modal is open');
  frame();
  assert.equal(access.focus, firstId, 'Tab wrapped to first control inside modal');

  // Shift+Tab from the first control wraps to the last control inside the modal.
  assert.equal(ctx.keyDown('Tab', true), true, 'Shift+Tab stays trapped');
  frame();
  assert.equal(access.focus, secondId);

  // Escape closes the sheet and returns keyboard focus to the opener.
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, false);
  assert.equal(access.focus, openerId, 'Escape returns focus to opener');
  assert.equal(access.byKey, true);
  assert.ok(access.nodes.some(n => n.label === 'Open sheet'), 'page controls immediately restored');
  assert.ok(!access.nodes.some(n => n.role === 'dialog'), 'closed sheet removed from screen readers immediately');

  // Next Tab moves from opener to Other on the page, never back into the fading sheet.
  assert.equal(ctx.keyDown('Tab'), true);
  frame();
  const otherId = access.nodes.find(n => n.label === 'Other')!.id;
  assert.equal(access.focus, otherId);
});

test('Escape closes an inner popup or blurs a focused text field before closing the sheet', () => {
  const { ctx } = makeCtx();
  const sheet = new Sheet({ title: 'Compose', closeButton: false });
  const field = new TextField('Hi');
  const menuBtn = new Button('More');
  const popup = new Popup(160);
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    ui.sheet(sheet, s => {
      s.textField(field);
      s.menuButton(menuBtn, popup, m => {
        m.menuItem('Archive');
      });
    });
    ctx.end();
  };

  sheet.open = true;
  popup.open = true;
  for (let i = 0; i < 4; i++) frame();

  // First Escape closes the inner popup, keeping the sheet open.
  ctx.keyDown('Escape');
  frame();
  assert.equal(popup.open, false);
  assert.equal(sheet.open, true);

  // Focus the text field via Tab; Escape blurs it first without closing the sheet.
  ctx.keyDown('Tab');
  frame();
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, true, 'field consumed Escape');

  // Next Escape closes the sheet itself.
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, false);
});

test('closing via the header close button by keyboard or Escape after a mouse open returns focus to the opener', () => {
  const { ctx, access } = makeCtx();
  const opener = new Button('Open');
  const inside = new Button('Inside');
  const sheet = new Sheet({ title: 'Info' });
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(opener)) sheet.open = true;
    ui.sheet(sheet, s => {
      s.button(inside);
    });
    ctx.end();
  };

  // Mouse click on opener -> Escape returns focus to opener.
  frame();
  const openerId = access.nodes.find(n => n.label === 'Open')!.id;
  ctx.pointerDown(vec2(40, 36));
  frame();
  ctx.pointerUp(vec2(40, 36));
  frame();
  assert.equal(sheet.open, true);
  frame();
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, false);
  assert.equal(access.focus, openerId, 'Escape returns focus to mouse-clicked opener');

  // Reopen by Enter on the now-focused opener; Enter on the header Close button returns focus.
  ctx.keyDown('Enter');
  frame();
  assert.equal(sheet.open, true);
  const closeId = access.nodes.find(n => n.label === 'Close')!.id;
  assert.equal(access.focus, closeId, 'header Close button is first focusable inside the sheet');
  frame();
  ctx.keyDown('Enter');
  frame();
  assert.equal(sheet.open, false);
  assert.equal(access.focus, openerId, 'keyboard close button returns focus to opener');
});


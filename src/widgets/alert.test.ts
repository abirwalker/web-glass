import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Alert } from './alert.ts';
import { Button } from './button.ts';
import { Sheet } from './sheet.ts';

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

test('an alert animates in, settles centered, and fades out to null when closed', () => {
  const theme = new Theme();
  const alert = new Alert({ title: 'Delete item?', message: 'This cannot be undone.' });
  assert.equal(alert.frame(SCREEN, theme, 1 / 60), null);

  alert.show();
  alert.measure(170);
  const first = alert.frame(SCREEN, theme, 1 / 60)!;
  assert.ok(first.shape.width() < 310, 'starts slightly scaled down');
  let f = first;
  for (let i = 0; i < 120; i++) f = alert.frame(SCREEN, theme, 1 / 60)!;
  assert.ok(Math.abs(f.shape.width() - 310) < 0.5);
  assert.ok(Math.abs(f.shape.center().x - 400) < 0.5 && Math.abs(f.shape.center().y - 300) < 0.5);
  assert.ok(!f.moving && f.presence > 0.99);

  alert.close();
  let frames = 0;
  while (alert.frame(SCREEN, theme, 1 / 60) && frames < 120) frames++;
  assert.ok(frames > 2 && frames < 60);
  assert.equal(alert.progress(), 0);
});

test('scrim clicks do not dismiss an alert and block clicks below; choosing an action returns its index', () => {
  const { ctx, access } = makeCtx();
  const bg = new Button('Behind');
  let bgClicks = 0;
  const alert = new Alert({
    title: 'Delete file?',
    message: 'This removes the file from your workspace.',
    icon: 'Trash',
    actions: [{ label: 'Cancel', kind: 'cancel' }, { label: 'Delete', kind: 'destructive' }],
  });
  let clock = 0;
  let picked: number | null = null;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(bg)) bgClicks++;
    const res = ui.alert(alert);
    if (res !== null) picked = res;
    ctx.end();
  };

  alert.open = true;
  for (let i = 0; i < 90; i++) frame();

  // Click over the background button: scrim blocks it without dismissing the alert.
  ctx.pointerDown(vec2(40, 36));
  frame();
  ctx.pointerUp(vec2(40, 36));
  frame();
  assert.equal(alert.open, true, 'scrim click does not dismiss alert');
  assert.equal(bgClicks, 0);
  assert.equal(picked, null);

  // Click the Delete action button directly.
  const del = access.nodes.find(n => n.label === 'Delete')!;
  const c = del.rect.center();
  ctx.pointerDown(c);
  frame();
  ctx.pointerUp(c);
  frame();
  assert.equal(alert.open, false);
  assert.equal(picked, 1);
});

test('alert traps Tab, exposes alertdialog role, and Escape triggers the cancel action and restores focus', () => {
  const { ctx, access } = makeCtx();
  const opener = new Button('Delete...');
  const alert = new Alert({
    title: 'Reset settings?',
    message: 'All preferences return to defaults.',
    actions: [{ label: 'Cancel', kind: 'cancel' }, { label: 'Reset', kind: 'destructive' }],
  });
  let clock = 0;
  let picked: number | null = null;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(opener)) alert.open = true;
    const res = ui.alert(alert);
    if (res !== null) picked = res;
    ctx.end();
  };

  frame();
  ctx.keyDown('Tab');
  frame();
  const openerId = access.focus!;
  ctx.keyDown('Enter');
  frame();
  assert.equal(alert.open, true);
  assert.ok(access.nodes.some(n => n.role === 'alertdialog' && n.label === 'Reset settings?'));
  assert.ok(!access.nodes.some(n => n.label === 'Delete...'), 'background opener hidden while alert is open');

  const cancelId = access.nodes.find(n => n.label === 'Cancel')!.id;
  const resetId = access.nodes.find(n => n.label === 'Reset')!.id;
  assert.equal(access.focus, cancelId);
  frame();

  assert.equal(ctx.keyDown('Tab'), true);
  frame();
  assert.equal(access.focus, resetId);
  assert.equal(ctx.keyDown('Tab'), true, 'Tab wraps inside alert instead of leaving');
  frame();
  assert.equal(access.focus, cancelId);

  ctx.keyDown('Escape');
  frame();
  assert.equal(alert.open, false);
  assert.equal(picked, 0, 'Escape chooses the cancel action');
  assert.equal(access.focus, openerId, 'Escape returns focus to opener');
  assert.equal(access.byKey, true);
});

test('stacked alert over an open sheet closes first on Escape and returns focus to the sheet button', () => {
  const { ctx, access } = makeCtx();
  const pageOpener = new Button('Open sheet');
  const innerOpener = new Button('Delete item');
  const sheet = new Sheet({ title: 'Item', closeButton: false });
  const alert = new Alert({
    title: 'Confirm delete?',
    actions: [{ label: 'Cancel', kind: 'cancel' }, { label: 'Delete', kind: 'destructive' }],
  });
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    if (ui.button(pageOpener)) sheet.open = true;
    // Sheet drawn before alert so we verify top-modal ordering, not call order.
    ui.sheet(sheet, s => {
      if (s.button(innerOpener)) alert.open = true;
    });
    ui.alert(alert);
    ctx.end();
  };

  frame();
  ctx.keyDown('Tab');
  frame();
  const pageOpenerId = access.focus!;
  ctx.keyDown('Enter');
  frame();
  assert.equal(sheet.open, true);
  const innerOpenerId = access.nodes.find(n => n.label === 'Delete item')!.id;
  assert.equal(access.focus, innerOpenerId);
  frame();

  // Open alert from inside the sheet.
  ctx.keyDown('Enter');
  frame();
  assert.equal(alert.open, true);
  const cancelId = access.nodes.find(n => n.label === 'Cancel')!.id;
  assert.equal(access.focus, cancelId, 'focus moved into stacked alert');
  assert.ok(!access.nodes.some(n => n.label === 'Delete item'), 'sheet controls hidden beneath alert');
  frame();

  // First Escape closes only the alert and returns focus to the button inside the sheet.
  ctx.keyDown('Escape');
  frame();
  assert.equal(alert.open, false);
  assert.equal(sheet.open, true, 'sheet stays open beneath dismissed alert');
  assert.equal(access.focus, innerOpenerId, 'focus returned to sheet button');

  // Second Escape closes the sheet and returns focus to the page opener.
  ctx.keyDown('Escape');
  frame();
  assert.equal(sheet.open, false);
  assert.equal(access.focus, pageOpenerId, 'focus returned to page opener');
});

test('Escape dismisses a lone destructive alert without activating it', () => {
  const { ctx } = makeCtx();
  const alert = new Alert({
    title: 'Delete everything?',
    actions: [{ label: 'Delete', kind: 'destructive' }],
  });
  let clock = 0;
  let picked: number | null = null;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const res = new Ui(ctx, rect(0, 0, 800, 600)).alert(alert);
    if (res !== null) picked = res;
    ctx.end();
  };

  alert.open = true;
  frame();
  frame();
  ctx.keyDown('Escape');
  frame();
  assert.equal(alert.open, false);
  assert.equal(picked, null, 'lone destructive action must not fire on Escape');
});

test('a long alert message scrolls inside a short viewport while keeping actions inside the card', () => {
  const { ctx, access } = makeCtx();
  const longMessage = Array.from({ length: 24 }, (_, i) => `Line ${i + 1} with extra detail to wrap across rows.`).join(' ');
  const alert = new Alert({
    title: 'Storage almost full',
    message: longMessage,
    actions: [{ label: 'Later', kind: 'cancel' }, { label: 'Manage', kind: 'default' }],
  });
  let clock = 0;
  let picked: number | null = null;
  const shortScreen = vec2(600, 260);
  const frame = () => {
    ctx.begin(shortScreen, 1, (clock += 1 / 60));
    const res = new Ui(ctx, rect(0, 0, shortScreen.x, shortScreen.y)).alert(alert);
    if (res !== null) picked = res;
    ctx.end();
  };

  alert.open = true;
  for (let i = 0; i < 90; i++) frame();
  const dialog = access.nodes.find(n => n.role === 'alertdialog')!;
  const manage = access.nodes.find(n => n.role === 'button' && n.label === 'Manage')!;
  assert.ok(manage.rect.max.y <= dialog.rect.max.y, 'action button stays inside alert bounds');
  assert.ok(alert.scroller.max() > 0, 'long message overflows into its scroll area');

  const c = manage.rect.center();
  ctx.pointerDown(c);
  frame();
  ctx.pointerUp(c);
  frame();
  assert.equal(picked, 1, 'action button remains clickable when message scrolls');
});


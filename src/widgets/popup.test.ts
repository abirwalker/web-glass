import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { place, Popup } from './popup.ts';

const SCREEN = rect(0, 0, 800, 600);

test('a popup grows out of its anchor, settles at full size and flows back when closed', () => {
  const theme = new Theme();
  const popup = new Popup(200);
  const anchor = rect(100, 100, 80, 36);
  assert.equal(popup.frame(anchor, SCREEN, theme, 1 / 60), null, 'closed draws nothing');
  popup.open = true;
  const first = popup.frame(anchor, SCREEN, theme, 1 / 60)!;
  assert.ok(first.shape.width() < 90, 'starts at the anchor');
  assert.ok(first.show < 0.05, 'content waits for the bubble');
  popup.measure(150);
  let f = first;
  for (let i = 0; i < 120; i++) f = popup.frame(anchor, SCREEN, theme, 1 / 60)!;
  assert.ok(Math.abs(f.shape.width() - 200) < 0.5 && Math.abs(f.shape.height() - 150) < 0.5);
  assert.equal(f.shape.min.y, 100, 'below the anchor, from its top');
  assert.ok(f.show > 0.99 && f.blur < 0.5 && !f.moving);

  popup.open = false;
  let frames = 0;
  while (popup.frame(anchor, SCREEN, theme, 1 / 60) && frames < 120) frames++;
  assert.ok(frames > 3 && frames < 60, `gone after ${frames} frames`);
  assert.equal(popup.progress(), 0);
});

test('a popup goes above an anchor near the bottom, and stays on screen', () => {
  const r = place(rect(700, 500, 80, 36), vec2(230, 200), SCREEN);
  assert.equal(r.max.y, 536, 'grows up from the anchor');
  assert.equal(r.max.x, 780, 'right edge on the anchor on the right half');
  assert.ok(r.min.x >= 8 && r.min.y >= 8);
});

test('a menu button opens its menu, an item picks, and a press outside or Escape closes it', () => {
  const ctx = new Context();
  const button = new Button('Menu');
  const popup = new Popup(200);
  let clock = 0;
  let picked = -1;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 400, 400));
    ui.menuButton(button, popup, m => {
      for (let i = 0; i < 3; i++) if (m.menuItem(`Item ${i}`)) picked = i;
    });
    ctx.end();
  };
  const click = (x: number, y: number) => {
    ctx.pointerDown(vec2(x, y));
    frame();
    ctx.pointerUp(vec2(x, y));
    frame();
  };
  frame();
  click(30, 38);
  assert.equal(popup.open, true);
  for (let i = 0; i < 90; i++) frame();
  // Items start 8 points into the bubble, 36 high with 2 between.
  click(100, 20 + 8 + 38 + 18);
  assert.equal(picked, 1);

  click(600, 500);
  assert.equal(popup.open, false, 'a press outside closes it');

  click(30, 38);
  frame();
  frame();
  ctx.keyDown('Escape');
  frame();
  assert.equal(popup.open, false, 'Escape closes it');
});

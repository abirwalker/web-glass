import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { Rect, vec2 } from '../geometry.ts';
import { Surface, Theme } from '../theme.ts';
import { Button, type ButtonFrame } from './button.ts';

const theme = new Theme();
const content = Surface.content(false);
const rect = Rect.fromMinSize(vec2(100, 100), vec2(120, 36));
const run = (b: Button, frames = 90, surface = content) => {
  let f: ButtonFrame = b.frame(rect, theme, surface, 1 / 60);
  for (let i = 1; i < frames; i++) f = b.frame(rect, theme, surface, 1 / 60);
  return f;
};

test('a release over the button is a click; one dragged off is not', () => {
  const b = new Button('Next');
  run(b, 1);
  b.press(vec2(150, 118));
  run(b, 5);
  assert.equal(b.release(vec2(152, 120)), true);
  b.press(vec2(150, 118));
  b.pointer(vec2(400, 118));
  run(b, 5);
  assert.equal(b.release(vec2(400, 118)), false);
  assert.equal(b.release(vec2(150, 118)), false, 'a release without a press clicks nothing');
});

test('a held button swells, lights up under the pointer, and settles back exactly', () => {
  const b = new Button('Next');
  run(b, 1);
  b.press(vec2(120, 110));
  const held = run(b, 30);
  assert.ok(held.rect.height() > 40, `${held.rect.height()}`);
  assert.ok(held.labelScale > 1);
  const glow = held.glass!.glowAt!;
  assert.ok(glow.strength > 0.9);
  assert.ok(glow.position.x < rect.center().x && glow.position.y < rect.center().y, 'the light is where it was pressed');
  assert.ok(held.glass!.material.refraction > theme.regular.refraction);
  b.release(vec2(120, 110));
  const rest = run(b, 120);
  assert.deepEqual(rest.rect, rect);
  assert.equal(rest.glass!.glowAt, null);
  assert.equal(rest.moving, false);
});

test('a drag stretches the surface towards the pointer, but only so far', () => {
  const b = new Button('Next');
  run(b, 1);
  b.press(vec2(160, 118));
  b.pointer(vec2(560, 118));
  const f = run(b, 60);
  assert.ok(f.rect.center().x > rect.center().x + 3);
  assert.ok(f.rect.center().x < rect.center().x + 10, `${f.rect.center().x}`);
});

test('on glass a button is a fill, not glass', () => {
  const b = new Button('Next');
  const f = run(b, 2, Surface.glass(0));
  assert.equal(f.glass, null);
  assert.equal(f.fills.length, 2);
  const p = run(new Button('Go', { kind: 'prominent' }), 2, Surface.glass(0));
  assert.deepEqual([p.fills[0], p.labelColor], [theme.accent, Color.WHITE]);
});

test('prominent glass is tinted with the accent', () => {
  const f = run(new Button('Go', { kind: 'prominent' }), 2);
  assert.equal(f.glass!.material.tint!.a, 0.86);
  assert.deepEqual(f.labelColor, Color.WHITE);
  assert.equal(run(new Button('Go', { kind: 'clear' }), 2).glass!.material.blur, theme.clear.blur);
});

test('reduced motion keeps the button still, lit where it is pressed', () => {
  const t = new Theme();
  t.reduceMotion = true;
  const b = new Button('Next');
  b.frame(rect, t, content, 1 / 60);
  b.press(vec2(150, 118));
  let f!: ButtonFrame;
  for (let i = 0; i < 30; i++) f = b.frame(rect, t, content, 1 / 60);
  assert.equal(f.rect.height(), 36);
  assert.ok(f.glass!.glowAt, 'the light under the pointer still shows the press');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Theme, Surface } from '../theme.ts';
import { rect, vec2 } from '../geometry.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { ButtonGroup } from './button-group.ts';
import { Checkbox, RadioGroup } from './checkbox.ts';

// Runs `f` in one frame of `ctx` with a Ui over the top left of the screen.
function frames(f: (ui: Ui) => void) {
  const ctx = new Context();
  let clock = 0;
  const run = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    f(new Ui(ctx, rect(0, 0, 400, 600)));
    ctx.end();
  };
  const click = (x: number, y: number) => {
    ctx.pointerDown(vec2(x, y));
    run();
    ctx.pointerUp(vec2(x, y));
    run();
  };
  return { ctx, run, click };
}

test('a checkbox flips on a click or Space, and draws its tick stroke by stroke', () => {
  const box = new Checkbox('Remember');
  let flips = 0;
  const { ctx, run, click } = frames(ui => {
    if (ui.checkbox(box)) flips++;
  });
  run();
  click(10, 14);
  assert.deepEqual([box.on, flips], [true, 1]);
  const theme = new Theme();
  const early = new Checkbox('x', false);
  early.on = true;
  const f1 = early.frame(rect(0, 0, 100, 28), theme, Surface.content(false), 1 / 60);
  assert.ok(f1.tick.length <= 1, 'the first stroke comes first');
  let f = f1;
  for (let i = 0; i < 60; i++) f = early.frame(rect(0, 0, 100, 28), theme, Surface.content(false), 1 / 60);
  assert.equal(f.tick.length, 2);

  ctx.keyDown('Tab');
  run();
  ctx.keyDown(' ');
  run();
  assert.equal(box.on, false, 'Space unchecks the focused box');
});

test('radio buttons pick the one clicked, and its dot grows in', () => {
  const group = new RadioGroup(['Top', 'Bottom']);
  const { run, click } = frames(ui => {
    ui.radios(group);
  });
  run();
  run();
  // Rows are 28 high with 4 between.
  click(10, 28 + 4 + 14);
  assert.equal(group.selected, 1);
  const f = group.frame(0, rect(0, 0, 100, 28), new Theme(), Surface.content(false), 1 / 60);
  assert.ok(f.dot!.width() < 8.5, 'the old choice shrinks its dot');
});

test('a button group reports the button clicked', () => {
  const group = new ButtonGroup([{ icon: 'ChevronLeft', label: 'Previous' }, { icon: 'ChevronRight', label: 'Next' }]);
  let clicked: number | null = null;
  const { run, click } = frames(ui => {
    const i = ui.buttonGroup(group);
    if (i !== null) clicked = i;
  });
  run();
  // Buttons are 44 wide: the control height plus 8.
  click(44 + 20, 20);
  assert.equal(clicked, 1);
});

test('a progress bar eases to its value, and a link clicks', () => {
  let value = 0;
  let width = 0;
  let linked = 0;
  const { ctx, run, click } = frames(ui => {
    ui.progress(value);
    if (ui.link('Open')) linked++;
  });
  // Text 10 points per character and 20 tall, measured but not drawn.
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  run();
  value = 1;
  run();
  // The fill is the second shape; it has not jumped to the full width.
  const shapes = ctx.paint.shapes();
  width = shapes[28 + 2]! - shapes[28]!;
  assert.ok(width > 0 && width < 400, `eases, at ${width}`);
  // Below the 6 point bar and the 10 point gap.
  click(5, 6 + 10 + 10);
  assert.equal(linked, 1);
});

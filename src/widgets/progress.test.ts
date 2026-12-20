import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { SHAPE_INST_FIELD, SHAPE_INST_WORDS } from '../gpu/paint-list.ts';
import type { TextLayout } from '../gpu/text.ts';
import type { AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';

function frame(ctx: Context, time: number, draw: (ui: Ui) => void) {
  ctx.begin(vec2(240, 180), 1, time);
  draw(new Ui(ctx, ctx.screen));
  ctx.end();
}

test('a gauge reports the clamped target while the visible arc eases and settles', () => {
  const ctx = new Context();
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: items => { nodes = items; } };
  const draw = (value: number) => (ui: Ui) => {
    const bounds = ui.name('Battery').gauge(value, 'Charge');
    assert.equal(bounds.width(), 64);
  };
  frame(ctx, 0, draw(-1));
  assert.equal(ctx.paint.shapeCount, 1);
  assert.equal(nodes[0]?.value, 0);
  frame(ctx, 1 / 60, draw(2));
  assert.equal(nodes[0]?.role, 'meter');
  assert.equal(nodes[0]?.label, 'Battery');
  assert.equal(nodes[0]?.value, 1);
  assert.equal(ctx.paint.shapeCount, 2);
  const sweep = () => ctx.paint.shapes()[SHAPE_INST_WORDS + SHAPE_INST_FIELD.radius + 1]!;
  assert.ok(sweep() > 0 && sweep() < Math.PI);
  assert.equal(ctx.nextRepaint(), 0);
  for (let i = 2; i <= 120 && ctx.nextRepaint() === 0; i++) frame(ctx, i / 60, draw(1));
  assert.ok(sweep() > 6 && sweep() < 2 * Math.PI);
  assert.equal(ctx.nextRepaint(), Infinity);
});

test('reduced motion cancels a gauge transition even after motion resumes', () => {
  const ctx = new Context();
  frame(ctx, 0, ui => ui.gauge(0, ''));
  frame(ctx, 0.01, ui => ui.gauge(1, ''));
  ctx.theme.reduceMotion = true;
  frame(ctx, 0.02, ui => ui.gauge(0.5, ''));
  assert.equal(ctx.nextRepaint(), Infinity);
  const shapes = ctx.paint.shapes().slice();
  assert.equal(shapes[SHAPE_INST_WORDS + SHAPE_INST_FIELD.radius + 1], Math.fround(Math.PI));
  ctx.theme.reduceMotion = false;
  frame(ctx, 0.03, ui => ui.gauge(0.5, ''));
  assert.deepEqual(ctx.paint.shapes(), shapes);
  assert.equal(ctx.nextRepaint(), Infinity);
});

test('gauge labels fit the inner circle and keep the full accessible name', () => {
  const ctx = new Context();
  const drawn: TextLayout[] = [];
  ctx.glyphs = {
    layout: (text, style) => ({ text, style, width: text.length * style.size / 2, height: style.size, ascent: style.size * 0.8 }),
    entry: layout => { drawn.push(layout); return null; },
    icon: () => null,
  };
  const long = 'A label too long for a small gauge';
  let nodes: readonly AccessNode[] = [];
  ctx.accessHost = { update: items => { nodes = items; } };
  frame(ctx, 0, ui => {
    ui.gauge(0.4, 'Charging', { size: 80, labelSize: 20, thickness: 8, labelPadding: 8 });
    ui.gauge(0.2, long);
  });
  assert.equal(drawn[0]?.text, 'Charging');
  assert.equal(drawn[0]?.style.size, 11.5);
  assert.equal(drawn[1]?.text, '…');
  assert.equal(nodes[1]?.label, long);
});

test('a visible spinner advances eight spokes and stops scheduling when clipped or removed', () => {
  const ctx = new Context();
  const spin = (ui: Ui) => assert.equal(ui.spinner().height(), 24);
  frame(ctx, 0, spin);
  assert.equal(ctx.paint.shapeCount, 8);
  const first = ctx.paint.shapes().slice();
  assert.equal(ctx.nextRepaint(), 0);
  frame(ctx, 0.25, spin);
  assert.notDeepEqual(ctx.paint.shapes(), first);
  frame(ctx, 0.5, ui => { ui.clip = rect(0, 40, 200, 30); spin(ui); });
  assert.equal(ctx.nextRepaint(), Infinity);
  frame(ctx, 0.75, spin);
  assert.equal(ctx.nextRepaint(), 0);
  frame(ctx, 1, () => {});
  assert.equal(ctx.nextRepaint(), Infinity);
});

test('a reduced-motion spinner stays visible, static and idle', () => {
  const ctx = new Context();
  ctx.theme.reduceMotion = true;
  const spin = (ui: Ui) => assert.equal(ui.spinner({ size: 36 }).width(), 36);
  frame(ctx, 0, spin);
  const first = ctx.paint.shapes().slice();
  assert.equal(ctx.paint.shapeCount, 8);
  frame(ctx, 0.25, spin);
  assert.deepEqual(ctx.paint.shapes(), first);
  assert.equal(ctx.nextRepaint(), Infinity);
});

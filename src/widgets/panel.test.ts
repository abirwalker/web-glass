import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Corner, Material } from '../material.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { ScrollArea } from './scroll.ts';
import { Panel } from './panel.ts';

function fixture() {
  const ctx = new Context();
  let t = 0;
  function frame<R>(draw: (ui: Ui) => R) {
    ctx.begin(vec2(480, 320), 2, t += 1 / 60);
    const result = draw(new Ui(ctx, ctx.screen));
    ctx.end();
    return result;
  }
  function click(x: number, y: number) {
    ctx.pointerDown(vec2(x, y));
    ctx.pointerUp(vec2(x, y));
  }
  return { ctx, frame, click };
}

test('a panel snaps to physical pixels, pads its layout and keeps the parent cursor in place', () => {
  const { ctx, frame } = fixture();
  const panel = new Panel(rect(20.3, 30.1, 200, 100));
  const result = frame(ui => {
    const child = ui.panel(panel, body => {
      assert.ok(body.surface.isGlass);
      assert.deepEqual(body.maxRect, rect(34.5, 44, 172, 72));
      assert.deepEqual(body.clip, rect(20.5, 30, 200, 100));
      return body.availableWidth();
    });
    assert.deepEqual(ui.allocate(vec2(10, 10)).min, vec2(0, 0));
    return child;
  });
  assert.equal(result, 172);
  assert.equal(panel.corner, 28);
  assert.equal(ctx.paint.glass.glassCount, 1);
  assert.deepEqual(ctx.paint.probes()[0]?.rect, [41, 60, 441, 260]);
  panel.rect = rect(0, 0, 12, 40);
  assert.deepEqual(frame(ui => ui.panel(panel, body => body.maxRect.size())), vec2(0, 12));
});

test('adaptive panels keep their backdrop measurement when moved and follow theme changes', () => {
  const { ctx, frame } = fixture();
  const panel = new Panel(rect(10, 10, 180, 100), {
    material: Material.CLEAR, corner: Corner.CAPSULE, padding: 0, adaptive: true,
  });
  const draw = () => frame(ui => ui.panel(panel, body => {
    assert.deepEqual(body.maxRect, panel.rect);
    return body.surface.darkness();
  }));
  assert.equal(draw(), 0);
  const key = ctx.paint.probes()[0]!.key;
  ctx.adapter.apply([[key, 0.05, 0]]);
  panel.rect = panel.rect.translate(vec2(120, 0));
  for (let i = 0; i < 90; i++) draw();
  assert.equal(ctx.paint.probes()[0]!.key, key);
  assert.equal(draw(), 1);
  panel.adaptive = false;
  for (let i = 0; i < 90; i++) draw();
  assert.equal(draw(), 0);
});

test('regions pass empty space through, panels block it and inner controls win', () => {
  const { ctx, frame, click } = fixture();
  const panel = new Panel(rect(40, 40, 150, 100));
  const draw = () => frame(ui => {
    const front = ui.panel(panel, body => body.interact(body.nextId(), rect(60, 60, 30, 30), 'click').clicked);
    const back = ui.region('page', ctx.screen, body => {
      assert.equal(body.surface.isGlass, false);
      return body.interact(body.nextId(), ctx.screen, 'click').clicked;
    });
    ui.region('empty', ctx.screen, () => {});
    return [front, back];
  });
  draw();
  click(50, 50);
  assert.deepEqual(draw(), [false, false]);
  click(70, 70);
  assert.deepEqual(draw(), [true, false]);
  click(210, 70);
  assert.deepEqual(draw(), [false, true]);
});

test('overlapping panels route clicks in paint order, including after a raise', () => {
  const { frame, click } = fixture();
  const a = new Panel(rect(10, 10, 160, 120), { order: 'window' });
  const b = new Panel(rect(90, 10, 160, 120), { order: 'window' });
  const draw = (reverse = false) => frame(ui => {
    const clicked = (p: Panel) => ui.panel(p, body => body.interact(body.nextId(), body.maxRect, 'click').clicked);
    return (reverse ? [b, a] : [a, b]).filter(clicked)[0];
  });
  draw();
  draw(true);
  click(120, 50);
  assert.equal(draw(), b);
  click(40, 50);
  assert.equal(draw(), a);
  click(120, 50);
  assert.equal(draw(), a);
});

test('a region clips overflowing content and restores paint and input layers after an exception', () => {
  const { ctx, frame, click } = fixture();
  const draw = () => frame(ui => {
    const { clip, layer } = ctx.paint;
    const parent = rect(0, 0, 80, 80);
    ui.clip = parent;
    const child = rect(20, 20, 120, 40);
    assert.throws(() => ui.region('bad', child, () => { throw new Error('stop'); }), /stop/);
    assert.equal(ctx.paint.clip, clip);
    assert.equal(ctx.paint.layer, layer);
    return ui.region('child', child, body => {
      assert.deepEqual(body.clip, parent.intersect(child));
      assert.deepEqual(ctx.paint.clip, body.clip);
      return body.interact(body.nextId(), ctx.screen, 'click').clicked;
    });
  });
  draw();
  assert.equal(ctx.paint.glass.glassCount, 0);
  click(100, 40);
  assert.equal(draw(), false);
  click(40, 40);
  assert.equal(draw(), true);
});

test('a region inside a panel keeps its glass surface and receives clicks above the blocker', () => {
  const { frame, click } = fixture();
  const panel = new Panel(rect(0, 0, 180, 100));
  const button = new Button('Open');
  const draw = () => frame(ui => ui.panel(panel, body => body.region('actions', body.maxRect, child => {
    assert.equal(child.surface, body.surface);
    return child.button(button);
  })));
  draw();
  click(30, 30);
  assert.equal(draw(), true);
});

test('row-specific regions reuse the current layer as rows change', () => {
  const { ctx, frame } = fixture();
  frame(() => {});
  const before = ctx.layer('before', 'content');
  for (let i = 0; i < 100; i++) frame(ui => ui.region(String(i), ctx.screen, () => {}));
  assert.equal(ctx.layer('after', 'content'), before + 1);
});

test('fixed clips exclude hidden buttons from Tab and accessibility, including on resize', () => {
  const { ctx, frame } = fixture();
  const panel = new Panel(rect(0, 0, 180, 120), { padding: 0 });
  const button = new Button('Save');
  let labels: string[] = [];
  ctx.accessHost = { update: nodes => { labels = nodes.map(n => n.label); } };
  const draw = () => frame(ui => ui.panel(panel, body => body.region('actions', ctx.screen, child => {
    child.space(60);
    return child.button(button);
  })));
  draw();
  ctx.keyDown('Tab');
  draw();
  assert.ok(ctx.focused());
  assert.deepEqual(labels, ['Save']);
  panel.rect = rect(0, 0, 180, 40);
  ctx.keyDown('Enter');
  assert.equal(draw(), false);
  assert.deepEqual(labels, []);
  assert.equal(ctx.focused(), null);
  assert.equal(ctx.keyDown('Tab'), false);
});

test('a visible scroll area in a region can still reveal a button on Tab', () => {
  const { ctx, frame } = fixture();
  ctx.theme.reduceMotion = true;
  const area = new ScrollArea({ height: 80 });
  const button = new Button('Save');
  const draw = () => frame(ui => ui.region('page', rect(0, 0, 200, 100), body => body.scroll(area, content => {
    content.space(250);
    return content.button(button);
  })));
  draw();
  draw();
  ctx.keyDown('Tab');
  draw();
  draw();
  assert.ok(area.offset > 0);
  ctx.keyDown('Enter');
  assert.equal(draw(), true);
});

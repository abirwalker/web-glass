import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Button } from '../widgets/button.ts';
import { Slider } from '../widgets/slider.ts';
import { ScrollArea } from '../widgets/scroll.ts';
import { Switch } from '../widgets/switch.ts';
import { Context } from './context.ts';
import { Ui } from './ui.ts';

let clock = 0;
const frame = <R>(ctx: Context, f: (ui: Ui) => R, ppp = 1): R => {
  ctx.begin(vec2(800, 600), ppp, (clock += 1 / 60));
  const out = f(new Ui(ctx, rect(20, 20, 300, 500)));
  ctx.end();
  return out;
};

test('a column stacks items with the spacing, on whole pixels', () => {
  const ctx = new Context();
  const [a, b] = frame(ctx, ui => [ui.allocate(vec2(50, 10.3)), ui.allocate(vec2(50, 10))], 2);
  assert.deepEqual([a.min.y, a.max.y], [20, 30.5]);
  assert.equal(b.min.y, 40.5, `${b.min.y}`);
});

test('a centered row takes its size from the last frame and settles on the second', () => {
  const ctx = new Context();
  const run = () => frame(ctx, ui => ui.horizontal(row => [row.allocate(vec2(40, 20)), row.allocate(vec2(60, 30))] as const, 'center'));
  run();
  assert.equal(ctx.wantsRepaint(), true, 'the first frame was laid out without a size');
  const [a, b] = run();
  // 40 + 10 + 60 = 110 wide, centered in 300.
  assert.equal(a.min.x, 20 + 95);
  assert.equal(b.max.x, 20 + 95 + 110);
  assert.equal(a.min.y, 25, 'shorter items are centered in the row');
});

test('a slider takes a quick track click once even if the pointer has moved on', () => {
  for (const touch of [false, true]) {
    const ctx = new Context();
    const slider = new Slider(0);
    const draw = () => frame(ctx, ui => ui.slider(slider));
    draw();
    const center = vec2(170, 36);
    ctx.pointerDown(center, touch);
    ctx.pointerUp(center);
    ctx.pointerMove(vec2(295, 36));
    assert.equal(draw(), true);
    assert.equal(slider.value, 0.5);
    assert.equal(slider.isHeld(), false);
    assert.equal(draw(), false);
  }
});

test('a slider follows a drag routed by the context', () => {
  const ctx = new Context();
  const s = new Slider(0);
  let r = rect(0, 0, 0, 0);
  frame(ctx, ui => {
    ui.slider(s);
    r = ui.used();
  });
  ctx.pointerDown(vec2(r.min.x + 18, r.center().y));
  frame(ctx, ui => ui.slider(s));
  ctx.pointerMove(vec2(r.max.x - 18, r.center().y));
  const changed = frame(ctx, ui => ui.slider(s));
  assert.equal(changed, true);
  assert.ok(s.value > 0.99, `${s.value}`);
});

test('a switch flips with Space once Tab focuses it', () => {
  const ctx = new Context();
  const sw = new Switch(false);
  frame(ctx, ui => ui.switch(sw));
  ctx.keyDown('Tab');
  frame(ctx, ui => ui.switch(sw));
  ctx.keyDown(' ');
  assert.equal(frame(ctx, ui => ui.switch(sw)), true);
  assert.equal(sw.on, true);
});

test('Tab scrolls a control inside a scroll area into view, but not one outside it', () => {
  const ctx = new Context();
  const area = new ScrollArea({ height: 200 });
  const outside = new Switch(false);
  const inside = Array.from({ length: 20 }, () => new Switch(false));
  const draw = () => frame(ctx, ui => {
    ui.switch(outside);
    ui.scroll(area, content => inside.forEach(s => content.switch(s)));
  });
  for (let i = 0; i < 3; i++) draw();
  area.jump(150, clock);
  for (let i = 0; i < 60; i++) draw();
  // The switch above the area overlaps its content sideways.
  ctx.keyDown('Tab');
  for (let i = 0; i < 60; i++) draw();
  assert.ok(Math.abs(area.offset - 150) < 0.5, `stays at ${area.offset}`);
  ctx.keyDown('Tab');
  for (let i = 0; i < 60; i++) draw();
  assert.ok(area.offset < 1, `scrolls to the first switch, at ${area.offset}`);
});

test('Tab wakes an idle scroll area to reveal the focused link', () => {
  const ctx = new Context();
  const area = new ScrollArea({ height: 100 });
  const draw = () => frame(ctx, ui => ui.scroll(area, content => {
    content.space(20);
    content.link('First');
    content.space(300);
    content.link('Last');
  }));
  const settle = () => {
    draw();
    for (let i = 0; i < 180 && ctx.nextRepaint() === 0; i++) draw();
    assert.notEqual(ctx.nextRepaint(), 0);
  };
  settle();
  ctx.keyDown('Tab');
  settle();
  assert.equal(ctx.nextRepaint(), Infinity);
  assert.equal(area.offset, 0);
  ctx.keyDown('Tab');
  settle();
  assert.ok(area.max() > 0);
  assert.equal(area.offset, area.max());
});

test('a widget drawn twice in one frame warns once, and one drawn each frame does not', () => {
  const ctx = new Context();
  const s = new Slider(0.5);
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => warnings.push(m);
  try {
    frame(ctx, ui => ui.slider(s));
    frame(ctx, ui => ui.slider(s));
    assert.equal(warnings.length, 0);
    frame(ctx, ui => { ui.slider(s); ui.slider(s); });
    frame(ctx, ui => { ui.slider(s); ui.slider(s); });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /Slider was drawn twice/);
  } finally {
    console.warn = warn;
  }
});

function wideTable() {
  const ctx = new Context();
  ctx.theme.reduceMotion = true;
  const page = new ScrollArea({ height: 220 });
  const table = new ScrollArea({ axis: 'horizontal', contentWidth: 900, height: 96, fade: 10 });
  const draw = () => frame(ctx, ui => ui.scroll(page, body => {
    body.scroll(table, inner => inner.table(['A', 'B', 'C'], [['1', '2', '3'], ['4', '5', '6']]));
    body.space(800);
  }));
  draw();
  draw();
  return { ctx, page, table, draw };
}

test('a wide table takes horizontal wheel input and leaves vertical movement to its parent', () => {
  const { ctx, page, table, draw } = wideTable();
  ctx.wheel(vec2(150, 20), vec2(120, 70));
  draw();
  assert.equal(page.offset, 20);
  assert.equal(table.x.offset, 150);
  assert.equal(table.x.max(), 600);
  assert.equal(table.offset, 0);
  assert.deepEqual([...ctx.paint.masks().slice(8, 12)], [10, 0, 10, 0]);
  ctx.wheel(vec2(50, 20), vec2(120, 190));
  draw();
  assert.equal(page.offset, 40);
  assert.equal(table.x.offset, 150);
});

test('a finger on a table row locks to one scroll area until release', () => {
  const { ctx, page, table, draw } = wideTable();
  ctx.pointerDown(vec2(200, 70), true);
  draw();
  ctx.pointerMove(vec2(160, 65));
  draw();
  ctx.pointerMove(vec2(135, 0));
  draw();
  assert.equal(table.x.offset, 65);
  assert.equal(page.offset, 0);
  ctx.pointerUp(vec2(135, 0));
  draw();
  ctx.pointerDown(vec2(200, 70), true);
  draw();
  ctx.pointerMove(vec2(195, 40));
  draw();
  assert.equal(page.offset, 30);
  assert.equal(table.x.offset, 65);
  ctx.pointerCancel();
  draw();
  assert.equal(page.isDragging(), false);
});

test('hovering the last table row does not block a horizontal track click', () => {
  const { ctx, table, draw } = wideTable();
  ctx.pointerDown(vec2(170, 110));
  ctx.pointerUp(vec2(170, 110));
  draw();
  assert.equal(table.x.offset, 300);
});

test('a short horizontal swipe can start and end between frames', () => {
  const { ctx, table, page, draw } = wideTable();
  ctx.pointerDown(vec2(160, 76), true);
  ctx.pointerUp(vec2(100, 73));
  draw();
  assert.equal(table.x.offset, 60);
  assert.equal(table.x.isDragging(), false);
  assert.equal(page.offset, 0);
});

test('two-axis scrolling measures padded content, drags the bottom bar and clamps after resize', () => {
  const ctx = new Context();
  ctx.theme.reduceMotion = true;
  const area = new ScrollArea({ axis: 'both', height: 180, padding: vec2(8, 4) });
  let width = 884;
  const draw = () => frame(ctx, ui => ui.scroll(area, body => body.allocate(vec2(width, 492))));
  draw();
  draw();
  assert.equal(area.x.max(), 600);
  assert.equal(area.max(), 320);
  ctx.wheel(vec2(60, 90), vec2(80, 80));
  assert.deepEqual(draw().min, vec2(-32, -66));
  ctx.pointerDown(vec2(170, 195));
  draw();
  assert.equal(area.x.offset, 300);
  ctx.pointerUp(vec2(315, 195));
  draw();
  assert.equal(area.x.offset, 600);
  assert.equal(area.offset, 90);
  width = 100;
  draw();
  draw();
  assert.equal(area.x.offset, 0);
});

test('Tab reveals a clipped button in a horizontal row and its vertical parent', () => {
  const ctx = new Context();
  ctx.theme.reduceMotion = true;
  const page = new ScrollArea({ height: 180 });
  const row = new ScrollArea({ axis: 'horizontal', height: 60 });
  const last = new Button('Last', { minWidth: 80 });
  const draw = () => frame(ctx, ui => ui.scroll(page, body => {
    body.space(300);
    return body.scroll(row, content => content.horizontal(r => {
      r.space(480);
      return r.button(last);
    }));
  }));
  draw();
  draw();
  ctx.keyDown('Tab');
  draw();
  draw();
  assert.ok(page.offset > 0 && row.x.offset > 0);
  assert.equal(row.x.offset, row.x.max());
  ctx.keyDown('Enter');
  assert.equal(draw(), true);
  row.x.jump(0, ctx.now());
  draw();
  ctx.pointerDown(vec2(510, 165));
  ctx.pointerUp(vec2(510, 165));
  assert.equal(draw(), false);
});

function scrollFixture() {
  const ctx = new Context();
  const area = new ScrollArea({ height: 212 });
  const draw = () => frame(ctx, ui => ui.scroll(area, body => body.allocate(vec2(100, 848))));
  draw();
  draw();
  return { ctx, area, draw };
}

test('a track click centers the thumb and can continue as a drag', () => {
  const { ctx, area, draw } = scrollFixture();
  ctx.pointerDown(vec2(314, 126));
  draw();
  assert.equal(area.offset, area.max() / 2);
  ctx.pointerMove(vec2(280, 201));
  draw();
  assert.equal(area.offset, area.max());
  ctx.pointerUp(vec2(280, 10));
  draw();
  assert.equal(area.offset, 0);
});

test('a thumb drag keeps the grab point and applies the final movement on release', () => {
  const { ctx, area, draw } = scrollFixture();
  ctx.pointerDown(vec2(314, 31));
  draw();
  assert.equal(area.offset, 0);
  ctx.pointerMove(vec2(314, 106));
  draw();
  assert.equal(area.offset, area.max() / 2);
  ctx.pointerUp(vec2(314, 181));
  draw();
  assert.equal(area.offset, area.max());
});

test('a finger swiping along the track scrolls the content instead of jumping the thumb', () => {
  const { ctx, area, draw } = scrollFixture();
  ctx.pointerDown(vec2(314, 150), true);
  draw();
  ctx.pointerMove(vec2(314, 100));
  draw();
  assert.ok(Math.abs(area.offset - 50) < 1, `follows the finger, at ${area.offset}`);
});

test('a finger on the thumb still drags it', () => {
  const { ctx, area, draw } = scrollFixture();
  ctx.pointerDown(vec2(314, 31), true);
  draw();
  ctx.pointerMove(vec2(314, 106));
  draw();
  assert.equal(area.offset, area.max() / 2);
});

test('a quick track tap works even when both events arrive in one frame', () => {
  const { ctx, area, draw } = scrollFixture();
  ctx.pointerDown(vec2(314, 225));
  ctx.pointerUp(vec2(314, 225));
  draw();
  assert.equal(area.offset, area.max());
});

test('virtual rows keep their positions and ids while measuring the entire list', () => {
  const ctx = new Context();
  const area = new ScrollArea({ height: 90, padding: { x: 8, y: 6 } });
  const draw = (count = 100000) => frame(ctx, ui => {
    ui.spacing = 4;
    const rows = new Map<number, { id: string; y: number }>();
    ui.scrollRows(area, 26, count, (row, i) => {
      assert.equal(row.availableWidth(), 284);
      assert.equal(row.availableHeight(), 26);
      assert.equal(row.spacing, 4);
      rows.set(i, { id: row.nextId(), y: row.maxRect.min.y });
    });
    return rows;
  });
  const top = draw();
  assert.deepEqual([...top.keys()], [0, 1, 2, 3, 4]);
  assert.equal(top.get(0)?.y, 26);
  assert.equal(area.max(), 3000000 - 4 + 12 - 90);
  area.jump(37, clock);
  const moved = draw();
  assert.equal(moved.get(1)?.id, top.get(1)?.id);
  assert.equal(moved.get(1)?.y, 19);
  assert.equal(moved.has(0), false);
  area.jump(area.max(), clock);
  const bottom = draw();
  assert.equal(bottom.get(99999)?.y, 78);
  assert.equal(bottom.size, 3);
  assert.equal(draw(0).size, 0);
  assert.equal(area.max(), 0);
});

test('virtual rows reject invalid dimensions before drawing', () => {
  const ctx = new Context();
  frame(ctx, ui => {
    for (const [height, count] of [[0, 1], [Infinity, 1], [20, -1], [20, 1.5]] as const) {
      assert.throws(() => ui.scrollRows(new ScrollArea(), height, count, () => assert.fail()), RangeError);
    }
  });
});

test('Tab crosses sparse virtual controls in both directions and exits the list', () => {
  const ctx = new Context();
  const area = new ScrollArea({ height: 140 });
  const buttons = [new Button('First'), new Button('Middle'), new Button('After')];
  const draw = () => frame(ctx, ui => {
    let calls = 0;
    ui.scrollRows(area, 48, 100000, (row, i) => {
      calls++;
      if (i === 0 || i === 50) row.button(buttons[i === 0 ? 0 : 1]!);
      else row.label(String(i));
    }, [0, 50]);
    assert.ok(calls < 10);
    ui.button(buttons[2]!);
  });
  const tab = (back = false) => {
    assert.ok(ctx.keyDown('Tab', back));
    draw();
    for (let i = 0; i < 180 && ctx.nextRepaint() === 0; i++) draw();
    return ctx.focused();
  };
  draw();
  draw();
  assert.equal(tab(), 'ui/1/row/0/1');
  assert.equal(tab(), 'ui/1/row/50/1');
  assert.ok(area.offset > 2400);
  assert.equal(tab(), 'ui/2');
  assert.equal(tab(true), 'ui/1/row/50/1');
  assert.equal(tab(true), 'ui/1/row/0/1');
  assert.equal(area.offset, 0);
});

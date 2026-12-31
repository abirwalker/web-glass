import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { Select } from './select.ts';
import { MorphSelect } from './morph-select.ts';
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

test('MorphSelect keeps a concentric inset and navigates in displayed order', () => {
  const {ctx, access} = makeCtx();
  const select = new MorphSelect(['Photo', 'Stripes', 'Dark', 'Light'], 2, {width:124});
  let tick = 0;
  const frame = () => {
    ctx.begin(vec2(400, 300), 1, ++tick/60);
    const changed = new Ui(ctx, rect(250, 14, 124, 270)).name('Backdrop').morphSelect(select);
    ctx.end();
    return changed;
  };
  frame();
  ctx.keyDown('Tab');
  frame();
  ctx.keyDown('Enter');
  frame();
  for (let i = 0; i < 60; ++i) frame();
  const rows = access.nodes.filter(node => node.role === 'option');
  assert.deepEqual(rows.map(row => row.label), ['Dark', 'Photo', 'Stripes', 'Light']);
  assert.equal(rows[0]!.id, access.focus);
  const anchor = access.nodes.find(node => node.role === 'combobox')!.rect;
  const shape = access.nodes.find(node => node.role === 'listbox')!.rect;
  assert.equal(anchor.max.x, shape.max.x);
  assert.equal(shape.width(), 184);
  assert.equal(rows[0]!.rect.min.y - shape.min.y, 6);
  assert.equal(rows[0]!.rect.min.x - shape.min.x, 6);
  assert.equal(shape.max.x - rows[0]!.rect.max.x, 6);
  assert.equal(shape.max.y - rows.at(-1)!.rect.max.y, 6);
  ctx.keyDown('ArrowDown');
  frame();
  assert.equal(access.focus, rows[1]!.id);
  ctx.keyDown('Enter');
  assert.equal(frame(), true);
  assert.equal(select.value(), 'Photo');
  assert.equal(select.open, false);
  ctx.keyDown(' ');
  frame();
  assert.equal(select.open, true);
  ctx.keyDown('Escape');
  frame();
  assert.equal(select.open, false);
  assert.equal(access.focus, access.nodes.find(node => node.role === 'combobox')!.id);
});

test('MorphSelect draws both ends of the stroke and skips spring motion when requested', () => {
  const theme = new Context().theme;
  const select = new MorphSelect(['One','Two'], 1, {popupWidth:210});
  const frame = () => select.morph.frame(select, rect(20,20,120,44), rect(0,0,400,300), theme, 1/60);
  const closed = frame();
  assert.equal(closed.stroke[0].y, closed.stroke[2].y);
  select.open = true;
  const opening = frame();
  assert.ok(opening.moving && opening.shape.width() > 120 && opening.shape.width() < 210);
  theme.reduceMotion = true;
  const open = frame();
  assert.equal(open.moving, false);
  assert.equal(open.shape.width(), 210);
  assert.equal(open.innerRadius, 16);
  assert.equal(open.stroke[0].y > open.stroke[2].y, true);
  assert.equal(open.rows[0]!.bounds.center().y, open.shape.min.y+28);
  select.open = false;
  assert.deepEqual(frame().stroke, closed.stroke);
});

test('a select opens on click, picks an option, closes, and closes on outside press', () => {
  const { ctx, access } = makeCtx();
  const select = new Select(['Sharp', 'Soft', 'Round', 'Extra round'], 2);
  let clock = 0;
  let changes = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 260, 400));
    if (ui.name('Corners').select(select)) changes++;
    ctx.end();
  };
  const click = (p: ReturnType<typeof vec2>) => {
    ctx.pointerDown(p);
    frame();
    ctx.pointerUp(p);
    frame();
  };

  frame();
  const combo = access.nodes.find(n => n.role === 'combobox')!;
  assert.equal(combo.label, 'Corners');
  assert.equal(combo.valueText, 'Round');
  assert.equal(combo.expanded, false);
  assert.equal(combo.owns, undefined);

  click(combo.rect.center());
  assert.equal(select.open, true);
  for (let i = 0; i < 90; i++) frame();

  const openCombo = access.nodes.find(n => n.role === 'combobox')!;
  const listbox = access.nodes.find(n => n.role === 'listbox')!;
  const options = access.nodes.filter(n => n.role === 'option');
  assert.equal(openCombo.expanded, true);
  assert.deepEqual(openCombo.owns, [listbox.id]);
  assert.equal(listbox.label, 'Corners');
  assert.deepEqual(listbox.owns, options.map(o => o.id));
  assert.deepEqual(options.map(o => [o.label, o.checked]), [
    ['Sharp', false], ['Soft', false], ['Round', true], ['Extra round', false],
  ]);

  click(options[0]!.rect.center());
  assert.equal(select.open, false);
  assert.equal(select.selected, 0);
  assert.equal(select.value(), 'Sharp');
  assert.equal(changes, 1);
  assert.equal(access.nodes.find(n => n.role === 'combobox')!.valueText, 'Sharp');
  assert.equal(access.nodes.some(n => n.role === 'listbox'), false, 'listbox vanishes as soon as select closes');

  // Reopen and dismiss by pressing outside.
  click(combo.rect.center());
  assert.equal(select.open, true);
  for (let i = 0; i < 60; i++) frame();
  click(vec2(650, 500));
  assert.equal(select.open, false);
  assert.equal(select.selected, 0);
});

test('keyboard Enter or Space opens, arrows move without fighting stationary cursor, Enter picks, and Escape restores focus', () => {
  const { ctx, access } = makeCtx();
  const select = new Select(['Small', 'Medium', 'Large'], 0);
  const after = new Button('After');
  let clock = 0;
  let changes = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 260, 400));
    if (ui.name('Size').select(select)) changes++;
    ui.button(after);
    ctx.end();
  };

  frame();
  const comboId = access.nodes.find(n => n.role === 'combobox')!.id;
  // Park mouse on the button to ensure a stationary cursor does not pull arrow highlight back.
  ctx.pointerMove(access.nodes.find(n => n.role === 'combobox')!.rect.center());
  ctx.keyDown('Tab');
  frame();
  assert.equal(access.focus, comboId);

  // Space opens and moves focus to the currently chosen option.
  ctx.keyDown(' ');
  frame();
  assert.equal(select.open, true);
  const opt0 = access.nodes.find(n => n.role === 'option' && n.label === 'Small')!.id;
  assert.equal(access.focus, opt0);

  // ArrowDown moves highlight through the options, stopping at the end.
  ctx.keyDown('ArrowDown');
  frame();
  const opt1 = access.nodes.find(n => n.role === 'option' && n.label === 'Medium')!.id;
  assert.equal(access.focus, opt1);
  assert.equal(select.highlighted, 1);

  ctx.keyDown('ArrowDown');
  frame();
  ctx.keyDown('ArrowDown');
  frame();
  const opt2 = access.nodes.find(n => n.role === 'option' && n.label === 'Large')!.id;
  assert.equal(access.focus, opt2, 'clamps at the last option');

  // Escape closes without changing selection and returns focus to the combobox button.
  ctx.keyDown('Escape');
  frame();
  assert.equal(select.open, false);
  assert.equal(select.selected, 0, 'Escape leaves selection unchanged');
  assert.equal(access.focus, comboId, 'Escape returns focus to combobox');
  assert.equal(access.byKey, true);

  // Enter reopens; ArrowDown + Enter picks Medium and returns focus to the combobox.
  ctx.keyDown('Enter');
  frame();
  assert.equal(select.open, true);
  ctx.keyDown('ArrowDown');
  frame();
  ctx.keyDown('Enter');
  frame();
  assert.equal(select.open, false);
  assert.equal(select.selected, 1);
  assert.equal(select.value(), 'Medium');
  assert.equal(changes, 1);
  assert.equal(access.focus, comboId, 'Enter pick returns focus to combobox');
  assert.equal(access.byKey, true);
});

test('a select inside a sheet closes first on Escape while keeping the sheet open', () => {
  const { ctx, access } = makeCtx();
  const sheet = new Sheet({ title: 'Preferences', closeButton: false });
  const select = new Select(['Light', 'Dark'], 0);
  let clock = 0;
  const frame = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(20, 20, 300, 400));
    ui.sheet(sheet, s => {
      s.name('Mode').select(select);
    });
    ctx.end();
  };

  sheet.open = true;
  frame();
  ctx.keyDown('Tab');
  frame();
  const comboId = access.nodes.find(n => n.role === 'combobox')!.id;
  assert.equal(access.focus, comboId);

  ctx.keyDown('Enter');
  frame();
  assert.equal(select.open, true);
  frame();

  ctx.keyDown('Escape');
  frame();
  assert.equal(select.open, false, 'Escape closes select first');
  assert.equal(sheet.open, true, 'sheet stays open');
  assert.equal(access.focus, comboId, 'focus returns to select inside sheet');
});

test('drawing the same Select twice in one frame warns once via Context.claim', () => {
  const ctx = new Context();
  const select = new Select(['A', 'B']);
  const warned: string[] = [];
  const orig = console.warn;
  console.warn = (...args: unknown[]) => warned.push(args.join(' '));
  try {
    let clock = 0;
    for (let i = 0; i < 2; i++) {
      ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 300, 400));
      ui.select(select);
      ui.select(select);
      ctx.end();
    }
    assert.equal(warned.length, 1);
    assert.match(warned[0]!, /Select/);
  } finally {
    console.warn = orig;
  }
});

test('MorphSelect scrolls to End and starts the next opening at the chosen row', () => {
  const {ctx, access} = makeCtx();
  ctx.theme.reduceMotion = true;
  const select = new MorphSelect(['A','B','C','D','E','F','G','H'], 2);
  let tick = 0;
  const frame = (key?: string) => {
    if (key) ctx.keyDown(key);
    ctx.begin(vec2(240,160),1,++tick/60);
    new Ui(ctx, rect(10,80,120,44)).morphSelect(select);
    ctx.end();
  };
  frame();
  frame('Tab');
  frame('Enter');
  frame('End');
  frame();
  const popup = access.nodes.find(n=>n.role==='listbox')!;
  assert.ok(popup.rect.max.y <= 160);
  const last = access.nodes.find(n=>n.role==='option' && n.label==='H')!;
  assert.equal(access.focus,last.id);
  assert.ok(last.rect.max.y <= 160);
  frame('Enter');
  assert.equal(select.value(),'H');
  frame();
  frame('Enter');
  assert.equal(select.morph.scroll.offset,0);
});

for (const input of ['wheel', 'swipe', 'tap', 'scrollbar']) {
  test(`MorphSelect handles ${input} over popup options`, () => {
    const {ctx} = makeCtx();
    ctx.theme.reduceMotion = true;
    const select = new MorphSelect(Array.from('ABCDEFGH'));
    select.open = true;
    let tick = 0;
    const frame = () => {
      ctx.begin(vec2(240,160),1,++tick/60);
      new Ui(ctx, rect(10,80,120,44)).morphSelect(select);
      ctx.end();
    };
    frame();
    const point = vec2(72,75);
    if (input === 'wheel') ctx.wheel(vec2(0,60),point);
    else if (input === 'scrollbar') {
      ctx.pointerDown(vec2(184,30));
      frame();
      ctx.pointerUp(vec2(184,90));
    } else {
      ctx.pointerDown(point,true);
      frame();
      if (input === 'tap') {
        ctx.pointerUp(vec2(72,74));
        frame();
        assert.equal(select.value(),'B');
        assert.equal(select.open,false);
        return;
      }
      ctx.pointerMove(vec2(72,15));
      frame();
      ctx.pointerUp(vec2(72,15));
    }
    frame();
    assert.ok(select.morph.scroll.offset >= 59);
    assert.equal(select.open,true);
    assert.equal(select.value(),'A');
  });
}

test('MorphSelect bounces below a fixed anchor and collapses from the visible choice', () => {
  const {ctx} = makeCtx();
  const select = new MorphSelect(Array.from('ABCDEFGHIJKLMNOPQRSTUVWX'));
  const screen = rect(0,0,528,420);
  const anchor = rect(390,14,124,44);
  let time = 0;
  const frame = () => {
    const f = select.morph.frame(select,anchor,screen,ctx.theme,1/60,time += 1/60);
    select.wasOpen = select.open;
    assert.equal(f.shape.min.y,anchor.min.y);
    assert.equal(f.shape.max.x,anchor.max.x);
    assert.ok(f.shape.max.y <= screen.max.y);
    return f;
  };
  select.open = true;
  const opening = Array.from({length:90},frame);
  const settled = opening.at(-1)!;
  assert.ok(opening.some(f => f.shape.height() > settled.shape.height() + 1));
  assert.equal(settled.scroll?.bar,0);
  select.morph.scroll.jump(select.morph.scroll.max(),time);
  const last = frame().rows.at(-1)!;
  select.selected = last.index;
  select.open = false;
  const closing = frame().rows.at(-1)!;
  assert.ok(closing.bounds.min.y > last.bounds.min.y - anchor.height());
  for (let i=0; i<90; i++) {
    const f = frame();
    if (f.shape.height() === anchor.height()) assert.equal(f.moving,false);
  }
  assert.equal(frame().rows.at(-1)!.bounds.center().y,anchor.center().y);
});

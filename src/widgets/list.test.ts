import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import { Switch } from './switch.ts';
import { NavList } from './list.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';

class FakeHost implements AccessHost {
  nodes: readonly AccessNode[] = [];
  focus: string | null = null;
  update(nodes: readonly AccessNode[], focus: string | null) {
    this.nodes = nodes;
    this.focus = focus;
  }
  find(label: string): AccessNode {
    const n = this.nodes.find(n => n.label === label);
    assert.ok(n, `no node called ${label}`);
    return n;
  }
}

function setup() {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.accessHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  let clock = 0;
  let width = 300;
  const run = (f: (ui: Ui) => void) => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    f(new Ui(ctx, rect(0, 0, width, 600)));
    ctx.end();
  };
  return { ctx, host, run, setWidth: (w: number) => { width = w; } };
}

const library = () => new NavList([
  { icon: 'Pencil', label: 'Notes' },
  { icon: 'Grid', label: 'Icons' },
  { icon: 'Photo', label: 'Photo' },
]);

test('a press selects the row under the pointer', () => {
  const { ctx, run } = setup();
  const list = library();
  const draw = () => { let changed = false; run(ui => { changed = ui.navList(list); }); return changed; };
  draw();
  // Rows are 38 tall on a 40 pitch from the top: the third spans y 80..118.
  ctx.pointerDown(vec2(150, 99));
  const onDown = draw();
  assert.equal(list.selected, 2, 'selection moves on the press, not the release');
  assert.equal(onDown, true, 'navList reported the change on the press');
  ctx.pointerUp(vec2(150, 99));
  const onUp = draw();
  assert.equal(onUp, false, 'the release alone reports nothing new');
  assert.equal(draw(), false, 'a later frame reports nothing new');
});

test('arrow keys move the selection and stop at both ends', () => {
  const { ctx, run } = setup();
  const list = library();
  const draw = () => run(ui => { ui.navList(list); });
  draw();
  ctx.keyDown('Tab');
  draw();
  ctx.keyDown('ArrowDown');
  draw();
  assert.equal(list.selected, 1);
  ctx.keyDown('ArrowDown');
  draw();
  ctx.keyDown('ArrowDown');
  draw();
  assert.equal(list.selected, 2, 'Down stops at the last row');
  ctx.keyDown('ArrowUp');
  draw();
  ctx.keyDown('ArrowUp');
  draw();
  ctx.keyDown('ArrowUp');
  draw();
  assert.equal(list.selected, 0, 'Up stops at the first row');
});

test('the list is one named tablist with a tab per row', () => {
  const { host, run } = setup();
  const list = new NavList([
    { icon: 'Pencil', label: 'Notes' },
    { icon: 'Grid', label: 'Icons' },
    { icon: 'Photo', label: 'Photo' },
  ], 1);
  run(ui => { ui.name('Library').navList(list); });
  const group = host.find('Library');
  assert.equal(group.role, 'tablist');
  const tabs = group.owns!.map(id => host.nodes.find(n => n.id === id)!);
  assert.deepEqual(tabs.map(t => [t.role, t.label]), [['tab', 'Notes'], ['tab', 'Icons'], ['tab', 'Photo']]);
  assert.deepEqual(tabs.map(t => t.checked), [false, true, false]);
});

test('a settings row names its first trailing control after the title', () => {
  const { host, run } = setup();
  const animate = new Switch(true);
  run(ui => { ui.settingsRow('Animate backdrop', row => row.switch(animate), { icon: 'Play' }); });
  run(ui => { ui.settingsRow('Animate backdrop', row => row.switch(animate), { icon: 'Play' }); });
  const node = host.find('Animate backdrop');
  assert.equal(node.role, 'switch');
  assert.equal(node.checked, true);
});

test('reduced motion settles the highlight without overshooting the row', () => {
  const travel = (reduceMotion: boolean) => {
    const theme = new Theme();
    theme.reduceMotion = reduceMotion;
    const list = library();
    list.selected = 2;
    const box = rect(0, 0, 300, 118);
    let furthest = 0;
    let highlight = list.frame(box, theme, 1 / 60).highlight;
    for (let i = 1; i < 90; i++) {
      highlight = list.frame(box, theme, 1 / 60).highlight;
      furthest = Math.max(furthest, highlight.min.y);
    }
    return { furthest, highlight };
  };
  const calm = travel(true);
  const lively = travel(false);
  // The lively spring is underdamped and overshoots the last row; the calm one does not.
  assert.ok(lively.furthest > 80.5, `the normal spring overshoots, to y=${lively.furthest}`);
  assert.ok(calm.furthest <= 80.5, `reduced motion never overshoots, to y=${calm.furthest}`);
  assert.ok(Math.abs(calm.highlight.min.y - 80) < 0.5, `settles on the last row, at y=${calm.highlight.min.y}`);
  assert.ok(Math.abs(calm.highlight.height() - 38) < 0.5, `at rest the highlight is one row, at height ${calm.highlight.height()}`);
});

test('rows and trailing controls follow a narrower width', () => {
  const { host, run, setWidth } = setup();
  const list = library();
  const animate = new Switch(false);
  const draw = () => run(ui => {
    ui.name('Library').navList(list);
    ui.settingsRow('Animate backdrop', row => row.switch(animate), { icon: 'Play' });
  });
  draw();
  draw();
  setWidth(180);
  draw();
  draw();
  const tabs = host.nodes.filter(n => n.role === 'tab');
  assert.equal(tabs.length, 3);
  for (const tab of tabs) assert.equal(tab.rect.width(), 180, `${tab.label} spans the new width`);
  const sw = host.find('Animate backdrop');
  assert.ok(sw.rect.max.x <= 180, `the trailing switch ends inside the new width, at x=${sw.rect.max.x}`);
});

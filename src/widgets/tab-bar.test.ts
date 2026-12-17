import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vec2 } from '../geometry.ts';
import { Theme } from '../theme.ts';
import { TabBar, type TabBarFrame } from './tab-bar.ts';

const theme = new Theme();
const center = vec2(300, 100);
const tabs = [
  { icon: 'Home', label: 'Home' },
  { icon: 'Search', label: 'Search' },
  { icon: 'Music', label: 'Music' },
] as const;
const run = (t: TabBar, frames = 120) => {
  let f: TabBarFrame = t.frame(center, theme, 1 / 60, 1);
  for (let i = 1; i < frames; i++) f = t.frame(center, theme, 1 / 60, 1);
  return f;
};

test('the bar fits its tabs, and the drop rests on the selected one', () => {
  const t = new TabBar(tabs, 1);
  assert.deepEqual(t.size(), vec2(77 * 2 + 86 + 8, 62));
  const f = run(t);
  assert.equal(f.drop.center().x, f.tabs[1]!.x);
  assert.ok(f.pill.a > 0.05, 'at rest the selection is a flat shade');
  assert.equal(f.lens.presence, 0);
  assert.equal(f.moving, false);
});

test('a tap selects the tab under it and the drop flows there', () => {
  const t = new TabBar(tabs);
  const f0 = run(t);
  const third = f0.tabs[2]!;
  t.down(third);
  run(t, 3);
  t.up(third);
  const f = run(t, 4);
  assert.equal(t.selected, 2);
  assert.ok(f.lens.presence > 0.2, 'it lifts on its way');
  const end = run(t, 150);
  assert.ok(Math.abs(end.drop.center().x - third.x) < 0.5, `${end.drop.center().x}`);
});

test('a drag carries the drop and lets go over the nearest tab', () => {
  const t = new TabBar(tabs);
  const f0 = run(t);
  t.down(f0.tabs[0]!);
  run(t, 10);
  const between = f0.tabs[1]!.lerp(f0.tabs[2]!, 0.6);
  t.move(between);
  const held = run(t, 40);
  assert.ok(Math.abs(held.drop.center().x - between.x) < 8, `${held.drop.center().x} ${between.x}`);
  assert.ok(held.drop.width() > 100, 'held, it swells into the blob');
  assert.ok(held.pill.a < 0.01);
  t.up(between);
  run(t, 2);
  assert.equal(t.selected, 2);
});

test('arrow keys step through the tabs and stop at the ends', () => {
  const t = new TabBar(tabs);
  run(t, 2);
  t.nudge(1);
  t.nudge(1);
  t.nudge(1);
  run(t, 2);
  assert.equal(t.selected, 2);
  t.nudge(-1);
  run(t, 2);
  assert.equal(t.selected, 1);
});

test('a tap on a far tab glides the drop there, not as fast as a drag follows the finger', () => {
  const t = new TabBar(tabs, 2);
  const f0 = run(t);
  const [from, to] = [f0.tabs[2]!.x, f0.tabs[0]!.x];
  t.down(f0.tabs[0]!);
  // Five frames held, about as long as a click.
  const f = run(t, 5);
  const travelled = (from - f.drop.center().x) / (from - to);
  assert.ok(travelled > 0.05 && travelled < 0.6, `the drop is ${Math.round(travelled * 100)}% of the way`);
  t.up(f0.tabs[0]!);
  assert.equal(run(t, 150).drop.center().x, to);
  assert.equal(t.selected, 0);
});

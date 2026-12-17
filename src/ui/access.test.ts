import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import { Button } from '../widgets/button.ts';
import { Checkbox } from '../widgets/checkbox.ts';
import { Segmented } from '../widgets/segmented.ts';
import { Slider } from '../widgets/slider.ts';
import { Switch } from '../widgets/switch.ts';
import type { AccessHost, AccessNode } from './access.ts';
import { Context } from './context.ts';
import { Ui } from './ui.ts';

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

function setup(f: (ui: Ui) => void) {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.accessHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  let clock = 0;
  const run = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    f(new Ui(ctx, rect(0, 0, 300, 600)));
    ctx.end();
  };
  return { ctx, host, run };
}

test('controls describe themselves in the order they are added', () => {
  const box = new Checkbox('Wrap lines', true);
  const volume = new Slider(0.25);
  const mute = new Switch(false);
  const { host, run } = setup(ui => {
    ui.strong('Sound');
    ui.button(new Button('Play'));
    ui.checkbox(box);
    ui.name('Volume').slider(volume);
    ui.name('Mute').switch(mute);
    ui.segmented(new Segmented(['Day', 'Night'], 1, l => l.length * 10));
  });
  run();
  assert.deepEqual(host.nodes.map(n => [n.role, n.label]), [
    ['text', 'Sound'], ['button', 'Play'], ['checkbox', 'Wrap lines'], ['slider', 'Volume'], ['switch', 'Mute'], ['radio', 'Day'], ['radio', 'Night'],
  ]);
  assert.equal(host.find('Wrap lines').checked, true);
  assert.equal(host.find('Volume').value, 0.25);
  assert.deepEqual([host.find('Day').checked, host.find('Night').checked], [false, true]);
});

test('what a screen reader does reaches the controls in the next frame', () => {
  const play = new Button('Play');
  const volume = new Slider(0.25);
  const mute = new Switch(false);
  const kind = new Segmented(['Day', 'Night'], 1, l => l.length * 10);
  let clicks = 0;
  const { ctx, host, run } = setup(ui => {
    if (ui.button(play)) clicks++;
    ui.name('Volume').slider(volume);
    ui.name('Mute').switch(mute);
    ui.segmented(kind);
  });
  run();
  ctx.accessAction(host.find('Play').id, { kind: 'click' });
  ctx.accessAction(host.find('Volume').id, { kind: 'set', value: 0.75 });
  ctx.accessAction(host.find('Mute').id, { kind: 'click' });
  ctx.accessAction(host.find('Day').id, { kind: 'click' });
  run();
  assert.equal(clicks, 1);
  assert.equal(volume.value, 0.75);
  assert.equal(mute.on, true);
  assert.equal(kind.selected, 0);
  run();
  assert.equal(clicks, 1, 'a click counts once');
  ctx.accessAction(host.find('Volume').id, { kind: 'focus' });
  run();
  assert.equal(host.focus, host.find('Volume').id);
});

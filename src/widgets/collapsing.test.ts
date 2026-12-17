import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { Button } from './button.ts';
import { Collapsing } from './collapsing.ts';

class FakeHost implements AccessHost {
  nodes: readonly AccessNode[] = [];
  update(nodes: readonly AccessNode[]) {
    this.nodes = nodes;
  }
  find(label: string): AccessNode | undefined {
    return this.nodes.find(n => n.label === label);
  }
}

function setup(section: Collapsing) {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.accessHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  const inside = new Button('Inside');
  const after = new Button('After');
  let clock = 0;
  const run = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 300, 600));
      ui.collapsing(section, body => {
        body.button(inside);
        body.space(60);
      });
      ui.button(after);
      ctx.end();
    }
  };
  return { ctx, host, run };
}

test('a closed section takes only its title, and its content stays hidden from screen readers', () => {
  const section = new Collapsing('More');
  const { host, run } = setup(section);
  run(3);
  assert.equal(host.find('More')?.expanded, false);
  assert.equal(host.find('Inside'), undefined);
  const titleBottom = host.find('More')!.rect.max.y;
  const afterTop = host.find('After')!.rect.min.y;
  assert.ok(afterTop - titleBottom < 20, `the next control sits under the title, ${afterTop - titleBottom} below it`);
});

test('a click opens it, and what follows moves down by the content', () => {
  const section = new Collapsing('More');
  const { ctx, host, run } = setup(section);
  run(3);
  const closedTop = host.find('After')!.rect.min.y;
  const title = host.find('More')!.rect.center();
  ctx.pointerDown(title);
  run();
  ctx.pointerUp(title);
  run(90);
  assert.equal(section.open, true);
  assert.equal(host.find('More')?.expanded, true);
  assert.ok(host.find('Inside'), 'the content reads once open');
  const moved = host.find('After')!.rect.min.y - closedTop;
  assert.ok(Math.abs(moved - section.height) < 1, `moved ${moved}, content is ${section.height}`);
});

test('Enter on the focused title closes an open section all the way to its title', () => {
  const section = new Collapsing('More', true);
  const { ctx, host, run } = setup(section);
  run(3);
  const openTop = host.find('After')!.rect.min.y;
  ctx.keyDown('Tab');
  run();
  ctx.keyDown('Enter');
  run(90);
  assert.equal(section.open, false);
  assert.equal(host.find('Inside'), undefined);
  const closedBy = openTop - host.find('After')!.rect.min.y;
  assert.ok(Math.abs(closedBy - section.height) < 1, `closed by ${closedBy}, content is ${section.height}`);
});

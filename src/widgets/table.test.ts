import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2 } from '../geometry.ts';
import type { AccessHost, AccessNode } from '../ui/access.ts';
import { Context } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';

class FakeHost implements AccessHost {
  nodes: readonly AccessNode[] = [];
  update(nodes: readonly AccessNode[]) {
    this.nodes = nodes;
  }
  find(label: string): AccessNode | undefined {
    return this.nodes.find(n => n.label === label);
  }
}

const HEADER = ['Name', 'Size'];
const ROWS = [['Notes.txt', '4 KB'], ['A photo with a very long name.jpg', '2 MB']];

function setup() {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.accessHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  let clock = 0;
  let below = 0;
  const run = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
      const ui = new Ui(ctx, rect(0, 0, 400, 600));
      ui.name('Files').table(HEADER, ROWS);
      below = ui.used().max.y;
      ctx.end();
    }
  };
  return { ctx, host, run, below: () => below };
}

test('columns share the width, and the table takes its header and rows', () => {
  const { host, run, below } = setup();
  run();
  assert.equal(host.find('Name')!.rect.min.x, 0);
  assert.equal(host.find('Size')!.rect.min.x, 200);
  assert.equal(host.find('4 KB')!.rect.min.x, 200);
  assert.equal(below(), 28 + 34 * 2);
});

test('screen readers get a named table of rows, with column headers and cells', () => {
  const { host, run } = setup();
  run();
  const table = host.find('Files')!;
  assert.equal(table.role, 'table');
  const rows = table.owns!.map(id => host.nodes.find(n => n.id === id)!);
  assert.deepEqual(rows.map(r => r.role), ['row', 'row', 'row']);
  const cells = (r: AccessNode) => r.owns!.map(id => host.nodes.find(n => n.id === id)!);
  assert.deepEqual(cells(rows[0]!).map(c => [c.role, c.label]), [['columnheader', 'Name'], ['columnheader', 'Size']]);
  assert.deepEqual(cells(rows[2]!).map(c => [c.role, c.label]), [['cell', ROWS[1]![0]], ['cell', '2 MB']]);
});

test('the row under the pointer lights up, and the header never does', () => {
  const { ctx, run } = setup();
  run();
  const fills = () => ctx.paint.shapeCount;
  const resting = fills();
  ctx.pointerMove(vec2(100, 45));
  run(20);
  assert.equal(fills(), resting + 1);
  ctx.pointerMove(vec2(100, 14));
  run(40);
  assert.equal(fills(), resting);
});

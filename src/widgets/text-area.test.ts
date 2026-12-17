import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2, type Rect } from '../geometry.ts';
import { Context, type TextHost, type TextKind } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { lineOf, TextArea, wrap } from './text-area.ts';

const tens = (s: string) => s.length * 10;
const texts = (t: string, lines: { start: number; end: number }[]) => lines.map(l => t.slice(l.start, l.end));

test('text wraps after the spaces between words and at line breaks', () => {
  const t = 'one two three\nfour';
  assert.deepEqual(texts(t, wrap(t, 75, tens)), ['one two ', 'three', 'four']);
  assert.deepEqual(texts('', wrap('', 75, tens)), ['']);
  assert.deepEqual(texts('a\n', wrap('a\n', 75, tens)), ['a', '']);
});

test('a word wider than the line breaks between its characters', () => {
  const t = 'abcdefghij xy';
  assert.deepEqual(texts(t, wrap(t, 40, tens)), ['abcd', 'efgh', 'ij ', 'xy']);
  // One character a line however narrow.
  assert.deepEqual(texts('ab', wrap('ab', 5, tens)), ['a', 'b']);
});

test('a caret at a wrap draws at the start of the next line', () => {
  const lines = wrap('one two three', 75, tens);
  assert.equal(lineOf(lines, 7), 0);
  assert.equal(lineOf(lines, 8), 1);
  assert.equal(lineOf(lines, 13), 1);
});

class FakeHost implements TextHost {
  kinds: TextKind[] = [];
  edit(_value: string, _anchor: number, _caret: number, _at: Rect, kind: TextKind) {
    this.kinds.push(kind);
  }
  stop() {}
}

// An area at the top left, 200 points wide, so 172 for text: 17 characters a line.
function setup(area: TextArea) {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.textHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  let clock = 0;
  let height = 0;
  const run = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    const ui = new Ui(ctx, rect(0, 0, 200, 600));
    ui.textArea(area);
    height = ui.used().height();
    ctx.end();
  };
  const settle = () => {
    for (let i = 0; i < 90; i++) run();
    return height;
  };
  return { ctx, host, run, settle };
}

test('a text area grows with its lines up to its most, and edits through a textarea', () => {
  const area = new TextArea('', { lines: 2, maxLines: 4 });
  const { ctx, host, run, settle } = setup(area);
  // The lines are 22 points, with 10 above and below.
  assert.equal(settle(), 2 * 22 + 20);
  ctx.pointerDown(vec2(30, 20));
  run();
  ctx.pointerUp(vec2(30, 20));
  run();
  assert.equal(ctx.textFieldAt(vec2(30, 20)), 'lines');
  assert.equal(host.kinds.at(-1), 'lines');
  area.text = 'a\nb\nc';
  assert.equal(settle(), 3 * 22 + 20);
  area.text = 'a\nb\nc\nd\ne\nf';
  assert.equal(settle(), 4 * 22 + 20);
});

test('up and down move between drawn lines and keep to the column they started from', () => {
  // Wraps as "the quick brown " / "fox" / "jumps over it".
  const area = new TextArea('the quick brown fox\njumps over it');
  const { ctx, run } = setup(area);
  run();
  ctx.pointerDown(vec2(14 + 120, 20));
  run();
  ctx.pointerUp(vec2(14 + 120, 20));
  run();
  assert.equal(area.caret, 12);
  ctx.keyDown('ArrowDown');
  run();
  // "fox" is shorter, so the caret stops at its end.
  assert.equal(area.caret, 19);
  ctx.keyDown('ArrowDown');
  run();
  assert.equal(area.caret, 32);
  ctx.keyDown('ArrowUp', true);
  run();
  assert.deepEqual([area.anchor, area.caret], [32, 19]);
  ctx.keyDown('Home');
  run();
  assert.deepEqual([area.anchor, area.caret], [16, 16]);
  ctx.keyDown('ArrowUp');
  ctx.keyDown('End');
  run();
  // The end of a wrapped line is before the space it wrapped after.
  assert.equal(area.caret, 15);
});

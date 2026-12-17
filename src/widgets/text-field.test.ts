import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rect, vec2, type Rect } from '../geometry.ts';
import { Context, type TextHost, type TextKind } from '../ui/context.ts';
import { Ui } from '../ui/ui.ts';
import { graphemeStops, paragraphAt, TextField, wordAt } from './text-field.ts';

class FakeHost implements TextHost {
  edits: { value: string; anchor: number; caret: number; kind: TextKind }[] = [];
  stops = 0;
  edit(value: string, anchor: number, caret: number, _at: Rect, kind: TextKind) {
    this.edits.push({ value, anchor, caret, kind });
  }
  stop() {
    this.stops++;
  }
}

// A field at the top left of the screen, text 10 points per character, with the host.
function setup(field: TextField) {
  const ctx = new Context();
  const host = new FakeHost();
  ctx.textHost = host;
  ctx.glyphs = { layout: (text, style) => ({ text, style, width: text.length * 10, height: 20, ascent: 15 }), entry: () => null, icon: () => null };
  let clock = 0;
  let last = { changed: false, submitted: false };
  const run = () => {
    ctx.begin(vec2(800, 600), 1, (clock += 1 / 60));
    last = new Ui(ctx, rect(0, 0, 300, 600)).textField(field);
    ctx.end();
    return last;
  };
  const click = (x: number, y: number) => {
    ctx.pointerDown(vec2(x, y));
    run();
    ctx.pointerUp(vec2(x, y));
    return run();
  };
  return { ctx, host, run, click };
}

test('a press focuses the field, puts the caret under the pointer and starts the host', () => {
  const field = new TextField('hello');
  const { ctx, host, run, click } = setup(field);
  run();
  assert.equal(ctx.textFieldAt(vec2(50, 18)), 'line');
  assert.equal(ctx.textFieldAt(vec2(50, 80)), null);
  // The text starts 14 points in; 33 is nearest the boundary after two characters.
  click(14 + 23, 18);
  assert.deepEqual([field.anchor, field.caret], [2, 2]);
  assert.deepEqual(host.edits.at(-1), { value: 'hello', anchor: 2, caret: 2, kind: 'line' });
});

test('typing in the host changes the text, Enter submits, Escape lets go', () => {
  const field = new TextField('');
  const { ctx, host, run, click } = setup(field);
  run();
  click(20, 18);
  ctx.textInput('hi', 2, 2);
  assert.equal(run().changed, true);
  assert.equal(field.text, 'hi');
  ctx.keyDown('Enter');
  assert.equal(run().submitted, true);
  ctx.keyDown('Escape');
  run();
  run();
  assert.equal(host.stops, 1, 'the host stops once the field lost focus');
  ctx.textInput('ignored', 0, 0);
  run();
  assert.equal(field.text, 'hi', 'nothing types into a field without focus');
});

test('a drag that moves within the frame it pressed in still selects from where it pressed', () => {
  const field = new TextField('hello');
  const { ctx, run } = setup(field);
  run();
  ctx.pointerDown(vec2(14, 18));
  ctx.pointerMove(vec2(14 + 30, 18));
  run();
  assert.deepEqual([field.anchor, field.caret], [0, 3]);
});

test('a drag selects, a password shows as dots, and the clear button empties the field', () => {
  const field = new TextField('secret', { password: true, clearButton: true });
  const { ctx, host, run, click } = setup(field);
  run();
  ctx.pointerDown(vec2(14, 18));
  run();
  ctx.pointerMove(vec2(14 + 40, 18));
  run();
  ctx.pointerUp(vec2(14 + 40, 18));
  run();
  assert.deepEqual(field.selection(), [0, 4]);
  assert.equal(host.edits.at(-1)!.kind, 'password');
  // The clear button sits 19 points in from the right end.
  click(300 - 19, 18);
  assert.equal(field.text, '');
});

test('the caret stops between characters, not inside one', () => {
  assert.deepEqual(graphemeStops('👍🏽a'), [0, 4, 5]);
  const field = new TextField('👍🏽a');
  field.select(1, 3);
  assert.deepEqual([field.anchor, field.caret], [0, 4]);
});

test('a word is the one the offset is in, or the one just before it', () => {
  const t = 'hello, big world';
  assert.deepEqual(wordAt(t, 1), [0, 5]);
  assert.deepEqual(wordAt(t, 5), [0, 5]);
  assert.deepEqual(wordAt(t, 8), [7, 10]);
  assert.deepEqual(wordAt(t, t.length), [11, 16]);
  assert.deepEqual(wordAt('', 0), [0, 0]);
  assert.deepEqual(paragraphAt('ab\ncd\nef', 4), [3, 5]);
  assert.deepEqual(paragraphAt('ab\ncd', 3), [3, 5]);
});

test('a double press selects a word, a drag goes on by words, and a triple press selects all', () => {
  const field = new TextField('one two three');
  const { ctx, run, click } = setup(field);
  run();
  // "two" spans 40 to 70 points past the text's start at 14.
  click(14 + 52, 18);
  ctx.pointerDown(vec2(14 + 52, 18));
  run();
  assert.deepEqual(field.selection(), [4, 7]);
  ctx.pointerMove(vec2(14 + 95, 18));
  run();
  assert.deepEqual([field.anchor, field.caret], [4, 13]);
  ctx.pointerUp(vec2(14 + 95, 18));
  run();
  ctx.pointerDown(vec2(14 + 52, 18));
  run();
  ctx.pointerUp(vec2(14 + 52, 18));
  run();
  ctx.pointerDown(vec2(14 + 52, 18));
  run();
  assert.deepEqual(field.selection(), [0, 13]);
});

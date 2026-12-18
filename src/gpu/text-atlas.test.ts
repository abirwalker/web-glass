import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TextAtlas } from './text-atlas.ts';

function setup(width: number, height: number) {
  const clears: number[][] = [];
  const writes: number[][] = [];
  let copies = 0;
  class Canvas {
    getContext() { return this; }
    measureText() { return { width, fontBoundingBoxAscent: height, fontBoundingBoxDescent: 0 }; }
    fillText() {}
    fillRect() {}
    clearRect(...bounds: number[]) { clears.push(bounds); }
    getImageData() { return { data: new Uint8ClampedArray([0, 0, 0, 255, 170, 170, 170, 255, 255, 255, 255, 255]) }; }
  }
  const original = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;
  let atlas: TextAtlas;
  try {
    atlas = new TextAtlas();
  } finally {
    if (original) globalThis.OffscreenCanvas = original;
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
  const queue = {
    writeTexture(_: unknown, pixels: Uint8ClampedArray) { writes.push([...pixels]); },
    copyExternalImageToTexture() { copies++; },
  };
  return {
    entry: (text: string, dark = false) => atlas.entry(atlas.layout(text, { size: 16 }), 16, dark),
    upload: () => atlas.upload({ queue } as unknown as GPUDevice, {} as GPUTexture),
    clears, writes, copies: () => copies,
  };
}

test('a full atlas reuses stale space before drawing without displacing this frame’s labels', () => {
  const { entry, upload, clears } = setup(2044, 1020);
  const old = entry('old')!;
  const keep = entry('keep')!;
  upload();
  assert.equal(entry('keep'), keep);
  const fresh = entry('fresh');
  assert.ok(fresh);
  assert.deepEqual(fresh.uv, old.uv);
  assert.deepEqual(clears, [[0, 0, 2048, 1024]]);
  assert.equal(entry('keep'), keep);
  assert.equal(entry('old'), null);
  upload();
  assert.equal(entry('fresh'), fresh);
  assert.ok(entry('old'));
});

test('dark coverage is premultiplied once and cached alongside canvas labels', () => {
  const { entry, upload, writes, copies } = setup(12, 10);
  const dark = entry('a', true);
  const light = entry('a');
  assert.notDeepEqual(dark?.uv, light?.uv);
  upload();
  assert.equal(entry('a', true), dark);
  assert.equal(entry('a'), light);
  upload();
  assert.equal(copies(), 1);
  assert.deepEqual(writes, [[255, 255, 255, 255, 85, 85, 85, 85, 0, 0, 0, 0]]);
});

test('fragmented shelves reuse stale slots without moving active labels', () => {
  const { entry, upload, clears } = setup(1020, 1020);
  const a = entry('A')!;
  const b = entry('B')!;
  const c = entry('C')!;
  const d = entry('D')!;
  upload();
  for (let i = 0; i < 3; i++) {
    assert.equal(entry('A'), a);
    assert.equal(entry('C'), c);
    assert.deepEqual(entry('E')?.uv, b.uv);
    assert.deepEqual(entry('F')?.uv, d.uv);
    assert.equal(entry('G'), null);
    upload();
  }
  assert.deepEqual(clears, [[1024, 0, 1024, 1024], [1024, 1024, 1024, 1024]]);
  entry('E');
  entry('F');
  assert.deepEqual(entry('B')?.uv, a.uv);
  assert.deepEqual(entry('D')?.uv, c.uv);
});

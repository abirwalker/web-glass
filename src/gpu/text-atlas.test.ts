import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TextAtlas } from './text-atlas.ts';

function setup(width: number, height: number) {
  const clears: number[][] = [];
  class Canvas {
    getContext() { return this; }
    measureText() { return { width, fontBoundingBoxAscent: height, fontBoundingBoxDescent: 0 }; }
    fillText() {}
    clearRect(...bounds: number[]) { clears.push(bounds); }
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
  const queue = { copyExternalImageToTexture() {} };
  return {
    entry: (text: string) => atlas.entry(atlas.layout(text, { size: 16 }), 16, false),
    upload: () => atlas.upload({ queue } as unknown as GPUDevice, {} as GPUTexture),
    clears,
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

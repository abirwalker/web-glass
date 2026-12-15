import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import { Corner } from '../material.ts';
import { PaintList, SHAPE_INST_FIELD, SHAPE_INST_WORDS, ShapeKind } from './paint-list.ts';
import { SHAPE_WGSL } from './shaders.ts';

const SETTINGS = { ppp: 2, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };

// Word offsets of the shader's Shape struct, by WebGPU's layout rules.
function shaderLayout() {
  const body = /struct Shape \{([^}]*)\}/.exec(SHAPE_WGSL)![1]!;
  const sizes: Record<string, number> = { f32: 1, u32: 1, vec2f: 2, vec4f: 4 };
  const offsets = new Map<string, number>();
  let at = 0;
  for (const [, field, type] of body.matchAll(/(\w+)\s*:\s*(\w+)\s*,/g)) {
    const size = sizes[type!]!;
    at = Math.ceil(at / size) * size;
    offsets.set(field!, at);
    at += size;
  }
  return { offsets, words: Math.ceil(at / 4) * 4 };
}

test('the packed layout matches the shader struct', () => {
  const { offsets, words } = shaderLayout();
  assert.equal(words, SHAPE_INST_WORDS);
  for (const [name, at] of Object.entries(SHAPE_INST_FIELD)) assert.equal(offsets.get(name), at, name);
});

test('a fill is packed in pixels with its resolved corner', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.fill(rect(10, 20, 100, 40), Corner.CAPSULE, Color.RED);
  const f = paint.shapes();
  assert.deepEqual([...f.subarray(0, 4)], [20, 40, 220, 120]);
  const [r, n] = Corner.resolve(Corner.CAPSULE, vec2(100, 40));
  assert.deepEqual([...f.subarray(SHAPE_INST_FIELD.radius, SHAPE_INST_FIELD.radius + 2)], [Math.fround(r.x * 2), Math.fround(r.y * 2)]);
  assert.equal(f[SHAPE_INST_FIELD.power], Math.fround(n));
  assert.equal(new Uint32Array(f.buffer)[SHAPE_INST_FIELD.kind], ShapeKind.RRECT);
});

test('strokes, shadows, lines and arcs set their own fields', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.stroke(rect(0, 0, 10, 10), 2, 1, Color.BLACK);
  paint.shadow(rect(0, 0, 10, 10), 2, 6, Color.black(0.2));
  paint.line(vec2(0, 0), vec2(10, 0), 2, Color.BLACK);
  paint.arc(vec2(50, 50), 10, 4, 0, 10, Color.RED, Color.BLUE);
  const f = paint.shapes();
  const u = new Uint32Array(f.buffer);
  const w = SHAPE_INST_WORDS;
  assert.equal(f[SHAPE_INST_FIELD.stroke], 2);
  assert.equal(f[w + SHAPE_INST_FIELD.soft], 12);
  assert.equal(u[2 * w + SHAPE_INST_FIELD.kind], ShapeKind.LINE);
  assert.equal(f[2 * w + SHAPE_INST_FIELD.stroke], 2);
  assert.equal(u[3 * w + SHAPE_INST_FIELD.kind], ShapeKind.ARC);
  // The sweep is at most a full turn.
  assert.ok(Math.abs(f[3 * w + SHAPE_INST_FIELD.radius + 1]! - Math.PI * 2) < 1e-6);
});

test('opacity fades what is added, and begin starts over', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.opacity = 0.5;
  paint.fill(rect(0, 0, 10, 10), 2, Color.WHITE);
  assert.equal(paint.shapes()[SHAPE_INST_FIELD.color + 3], 0.5);
  paint.begin(SETTINGS);
  assert.equal(paint.shapeCount, 0);
  assert.equal(paint.commands().length, 0);
  assert.equal(paint.opacity, 1);
});

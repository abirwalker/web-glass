import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import { Corner, Glass, glassShape, Material } from '../material.ts';
import { GLASS_FIELD, GLASS_WORDS, GlassList, SHAPE_FIELD, SHAPE_WORDS, type GlassSettings } from './glass-list.ts';
import { GLASS_WGSL } from './shaders.ts';

const SETTINGS: GlassSettings = { ppp: 2, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };

// Word offsets of a WGSL struct's fields, by WebGPU's layout rules for the types the shaders use.
function layout(name: string): { offsets: Map<string, number>; words: number } {
  const body = new RegExp(`struct ${name} \\{([^}]*)\\}`).exec(GLASS_WGSL)?.[1];
  assert.ok(body, `struct ${name} is in the shader`);
  const sizes: Record<string, number> = { f32: 1, u32: 1, vec2f: 2, vec4f: 4 };
  const offsets = new Map<string, number>();
  let at = 0;
  let align = 1;
  for (const [, field, type] of body.matchAll(/(\w+)\s*:\s*(\w+)\s*,/g)) {
    const size = sizes[type!];
    assert.ok(size, `${type} is a known type`);
    const fieldAlign = size === 4 ? 4 : size;
    at = Math.ceil(at / fieldAlign) * fieldAlign;
    offsets.set(field!, at);
    at += size;
    align = Math.max(align, fieldAlign);
  }
  return { offsets, words: Math.ceil(at / align) * align };
}

test('the packed layouts are the size of the shader structs', () => {
  assert.equal(layout('Glass').words, GLASS_WORDS);
  assert.equal(layout('GShape').words, SHAPE_WORDS);
});

test('the offsets read on the CPU match the shader structs', () => {
  const glass = layout('Glass').offsets;
  const shape = layout('GShape').offsets;
  const snake = (name: string) => name.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
  for (const [name, at] of Object.entries(GLASS_FIELD)) assert.equal(glass.get(snake(name)), at, name);
  for (const [name, at] of Object.entries(SHAPE_FIELD)) assert.equal(shape.get(name), at, name);
});

test('every value lands on its field of the shader struct', () => {
  const { offsets } = layout('Glass');
  const list = new GlassList();
  const glass = Glass.of(rect(10, 20, 100, 50), Corner.CAPSULE, Material.REGULAR).glow(vec2(30, 40), 0.5);
  list.add(glass, SETTINGS);
  const f = list.glasses();
  const u = new Uint32Array(f.buffer, 0, f.length);
  const word = (field: string) => offsets.get(field)!;
  assert.equal(u[word('shape_count')], 1);
  assert.equal(f[word('opacity')], 1);
  assert.equal(f[word('saturation')], Math.fround(Material.REGULAR.saturation));
  assert.equal(f[word('shadow_tint')], Math.fround(Material.REGULAR.shadowTint));
  assert.deepEqual([f[word('origin')], f[word('origin') + 1]], [120, 90]);
  assert.deepEqual([f[word('glow_pos')], f[word('glow_pos') + 1]], [60, 80]);
  assert.equal(f[word('glow')], 0.5);
  assert.equal(f[word('rim_width')], Math.fround(0.8 * 2));
  assert.deepEqual([...f.subarray(word('interior'), word('interior') + 4)], [0, 0, 0, 0]);
});

test('shapes are packed in pixels with their resolved corners', () => {
  const { offsets } = layout('GShape');
  const list = new GlassList();
  list.add(Glass.group([glassShape(rect(0, 0, 40, 40), Corner.CAPSULE), glassShape(rect(60, 0, 20, 20), 4, Color.RED)],
    Material.CLEAR), SETTINGS);
  assert.equal(list.shapeCount, 2);
  const s = list.shapes();
  const second = SHAPE_WORDS;
  assert.deepEqual([s[offsets.get('center')!], s[offsets.get('half')!]], [40, 40]);
  assert.equal(s[offsets.get('power')!], 2);
  assert.deepEqual([...s.subarray(second + offsets.get('tint')!, second + offsets.get('tint')! + 4)], [1, Math.fround(59 / 255), Math.fround(48 / 255), 1]);
});

test('absent glass draws nothing, and the list grows past its first size', () => {
  const list = new GlassList();
  list.add(Glass.of(rect(0, 0, 10, 10), 2, Material.REGULAR).withPresence(0), SETTINGS);
  assert.equal(list.glassCount, 0);
  for (let i = 0; i < 40; i++) list.add(Glass.of(rect(i, 0, 10, 10), 2, Material.REGULAR), SETTINGS);
  assert.equal(list.glassCount, 40);
  assert.equal(list.glasses()[39 * GLASS_WORDS + offsetOfOrigin()], (39 + 5) * 2);
  list.clear();
  assert.equal(list.glassCount + list.shapeCount, 0);
});

function offsetOfOrigin() {
  return layout('Glass').offsets.get('origin')!;
}

test('a thin element bends less, and reduced transparency frosts it', () => {
  const list = new GlassList();
  const { offsets } = layout('Glass');
  list.add(Glass.of(rect(0, 0, 200, 10), 5, Material.REGULAR), SETTINGS);
  list.add(Glass.of(rect(0, 0, 200, 10), 5, Material.REGULAR), { ...SETTINGS, reduceTransparency: true });
  const f = list.glasses();
  // Half of 10 points, at 0.98 of it, is all the depth there is room for.
  assert.equal(f[offsets.get('inner_height')!], Math.fround(4.9 * 2));
  assert.ok(f[GLASS_WORDS + offsets.get('face_lo')!]! > f[offsets.get('face_lo')!]!);
  assert.ok(f[GLASS_WORDS + offsets.get('blur')!]! > f[offsets.get('blur')!]!);
});

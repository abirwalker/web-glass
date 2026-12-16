import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from '../color.ts';
import { rect, vec2 } from '../geometry.ts';
import { Corner, Glass, Material } from '../material.ts';
import { MASK_WORDS, PaintList, SHAPE_INST_FIELD, SHAPE_INST_WORDS, ShapeKind } from './paint-list.ts';
import type { Icon } from '../icon.ts';
import type { AtlasEntry, GlyphSource, TextLayout, TextStyle } from './text.ts';
import { COMMON_WGSL, SHAPE_WGSL } from './shaders.ts';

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

test('masks combine with the current one and mark what is added', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  const outer = paint.addMask(rect(0, 0, 100, 100), 10);
  paint.withMask(outer, () => {
    const inner = paint.addMask(rect(10, 10, 20, 20), Corner.CAPSULE, true, { top: 4 });
    paint.withMask(inner, () => paint.fill(rect(0, 0, 50, 50), 4, Color.RED));
  });
  paint.fill(rect(0, 0, 50, 50), 4, Color.RED);
  assert.deepEqual([outer, paint.maskCount], [1, 2]);
  const m = paint.masks();
  const mu = new Uint32Array(m.buffer);
  // The inner mask is inverted, feathered at the top by 4 points (8 pixels), and its parent is the outer mask.
  assert.equal(m[MASK_WORDS + 7], 1);
  assert.equal(m[MASK_WORDS + 9], 8);
  assert.equal(mu[MASK_WORDS + 12], 1);
  const u = new Uint32Array(paint.shapes().buffer);
  assert.equal(u[SHAPE_INST_FIELD.mask], 2);
  assert.equal(u[SHAPE_INST_WORDS + SHAPE_INST_FIELD.mask], 0, 'the mask ends with withMask');
});

// Every label is 10 points wide per character and 20 tall with a 15 point ascent, at any size.
class FakeGlyphs implements GlyphSource {
  sizes: number[] = [];
  dark: boolean[] = [];
  layout(text: string, style: TextStyle): TextLayout {
    return { text, style, width: text.length * 10, height: 20, ascent: 15 };
  }
  icons: [Icon, number][] = [];
  icon(icon: Icon, px: number): AtlasEntry {
    this.icons.push([icon, px]);
    return { uv: [0.5, 0.5, 1, 1], size: [px + 4, px + 4], offset: [-2, -2] };
  }
  entry(layout: TextLayout, px: number, dark: boolean): AtlasEntry {
    this.sizes.push(px);
    this.dark.push(dark);
    const k = px / layout.style.size;
    return { uv: [0, 0, 0.5, 0.5], size: [layout.width * k + 4, 20 * k + 4], offset: [-2, -2 - 15 * k] };
  }
}

test('text lands with its baseline on a whole pixel', () => {
  const paint = new PaintList();
  paint.begin({ ...SETTINGS, ppp: 1.5 });
  const glyphs = new FakeGlyphs();
  paint.glyphs = glyphs;
  paint.text(vec2(10, 10.3), glyphs.layout('Hi', { size: 14 }), Color.BLACK);
  const f = paint.shapes();
  // The baseline at (10.3 + 15) × 1.5 = 37.95 rounds to 38; the quad starts its offset above it.
  const k = 1.5;
  assert.deepEqual([...f.subarray(0, 4)].map(v => +v.toFixed(3)), [15 - 2, 38 - 2 - 15 * k, 15 - 2 + 20 * k + 4, 38 - 2 - 15 * k + 20 * k + 4].map(v => +v.toFixed(3)));
  assert.equal(new Uint32Array(f.buffer)[SHAPE_INST_FIELD.kind], ShapeKind.GLYPH);
  assert.deepEqual(glyphs.sizes, [21]);
});

test('scaled text is rasterized near its final size, in half pixel steps', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  const glyphs = new FakeGlyphs();
  paint.glyphs = glyphs;
  const l = glyphs.layout('Clear', { size: 12.8 });
  paint.textCentered(rect(0, 0, 100, 34), l, Color.BLACK, 1.15);
  // 12.8 × 2 × 1.15 = 29.44 pixels, rasterized at 29.5.
  assert.deepEqual(glyphs.sizes, [29.5]);
  // Scaled about the cell's center, the quad stays centered on it.
  const f = paint.shapes();
  assert.ok(Math.abs((f[0]! + f[2]!) / 2 - 100) < 2, `${f[0]} ${f[2]}`);
});

test('text needs a glyph source', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.text(vec2(0, 0), { text: 'x', style: { size: 12 }, width: 6, height: 14, ascent: 11 }, Color.BLACK);
  assert.equal(paint.shapeCount, 0);
});

test('the mask layout matches the shaders', () => {
  const body = /struct Mask \{([^}]*)\}/.exec(COMMON_WGSL)![1]!;
  const sizes: Record<string, number> = { f32: 1, u32: 1, vec2f: 2, vec4f: 4 };
  const offsets = new Map<string, number>();
  let at = 0;
  for (const [, field, type] of body.matchAll(/(\w+)\s*:\s*(\w+)\s*,/g)) {
    const size = sizes[type!]!;
    at = Math.ceil(at / size) * size;
    offsets.set(field!, at);
    at += size;
  }
  assert.equal(Math.ceil(at / 4) * 4, MASK_WORDS);
  // addMask writes rect, radius, power, invert and feather from word 0, then the parent at 12.
  assert.deepEqual(['rect', 'radius', 'power', 'invert', 'feather', 'parent'].map(f => offsets.get(f)), [0, 4, 6, 7, 8, 12]);
});

test('dark and light text ask for their own raster', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  const glyphs = new FakeGlyphs();
  paint.glyphs = glyphs;
  const l = glyphs.layout('Hi', { size: 14 });
  paint.text(vec2(0, 0), l, Color.hex(0x1b1b1f));
  paint.text(vec2(0, 0), l, Color.WHITE);
  assert.deepEqual(glyphs.dark, [true, false]);
});

test('glass with a stat key is probed at its first shape, in pixels', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  paint.addGlass(Glass.of(rect(0, 0, 10, 10), 4, Material.REGULAR));
  const g = Glass.of(rect(10, 20, 30, 40), 4, Material.REGULAR);
  g.statKey = 9;
  paint.addGlass(g);
  assert.deepEqual(paint.probes(), [{ key: 9, glass: 1, rect: [20, 40, 80, 120] }]);
});

test('icons are rasterized at even pixel sizes and sit on whole pixels at that size', () => {
  const paint = new PaintList();
  paint.begin(SETTINGS);
  const glyphs = new FakeGlyphs();
  paint.glyphs = glyphs;
  paint.icon(vec2(50.3, 20.2), 17, 'Play', Color.BLACK);
  // 17 points at 2 pixels a point is 34 pixels: rasterized at 34, placed at whole pixels.
  assert.deepEqual(glyphs.icons, [['Play', 34]]);
  const f = paint.shapes();
  assert.deepEqual([...f.subarray(0, 4)], [Math.round(100.6 - 17) - 2, Math.round(40.4 - 17) - 2, Math.round(100.6 - 17) + 36, Math.round(40.4 - 17) + 36]);
  // While growing it is scaled a little from the nearest raster.
  paint.icon(vec2(50, 20), 17.6, 'Play', Color.BLACK);
  assert.deepEqual(glyphs.icons[1], ['Play', 36]);
  assert.ok(Math.abs(paint.shapes()[SHAPE_INST_WORDS + 2]! - paint.shapes()[SHAPE_INST_WORDS]! - 40 * 35.2 / 36) < 1e-3);
});

/**
 * What a frame draws, in order: shapes, text and glass, with masks. Ported from rust-glass's
 * `Painter` (paint.rs). Shapes are packed in the shape shader's `Shape` layout, glass through
 * {@link GlassList}, masks in the shaders' `Mask` layout. Positions are in points; the list
 * scales them to pixels.
 */
import { Color } from '../color.ts';
import { Rect, vec2, type Vec2 } from '../geometry.ts';
import { Corner, type Glass } from '../material.ts';
import { GlassList, type GlassSettings } from './glass-list.ts';
import type { Icon } from '../icon.ts';
import { fitPicture, type ImageFit, type Picture } from '../picture.ts';
import type { GlyphSource, TextLayout } from './text.ts';

/** 32 bit words in one `Shape` of the shape shader: 112 bytes. */
export const SHAPE_INST_WORDS = 28;
/** Word offsets of the `Shape` fields. */
export const SHAPE_INST_FIELD = {
  rect: 0, uv: 4, color: 8, color2: 12, radius: 16, stroke: 18, soft: 19, clip: 20, kind: 24, mask: 25, power: 26,
} as const;
/** 32 bit words in one `Mask` of the shaders: 64 bytes. */
export const MASK_WORDS = 16;

/** Fades at the edges of a mask, in points. */
export interface Feather {
  readonly left?: number;
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
}

/** A glass element to measure the backdrop behind: its key, its index in the glass list, and its first shape's rectangle in pixels. */
export interface Probe {
  readonly key: number;
  readonly glass: number;
  readonly rect: readonly [number, number, number, number];
}

/** The shape kinds of the shader. */
export const ShapeKind = { RRECT: 0, GLYPH: 1, SPRITE: 2, IMAGE: 3, ARC: 4, LINE: 5 } as const;

/** One drawing command: shape or glass `index`, on `layer`. */
export interface Command {
  readonly glass: boolean;
  readonly index: number;
  readonly layer: number;
  /** For an image, its picture in {@link PaintList.pictures}; -1 for anything else. */
  readonly picture: number;
}

export class PaintList {
  /** Glass of the frame. */
  readonly glass = new GlassList();
  /** Settings glass is drawn with. Set by {@link PaintList.begin}. */
  settings: GlassSettings = { ppp: 1, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };
  /** Nothing is drawn outside this rectangle, in points. */
  clip: Rect = Rect.EVERYTHING;
  /** Opacity applied to everything added. */
  opacity = 1;
  /** The mask applied to everything added, from {@link PaintList.addMask}. 0 is none. */
  mask = 0;
  /** The layer everything added goes to. See {@link PaintList.order}. */
  layer = 0;
  /** Where {@link PaintList.text} gets its glyphs. The renderer's atlas, usually. */
  glyphs: GlyphSource | null = null;
  private maskData = new ArrayBuffer(MASK_WORDS * 4 * 8);
  /** Masks added since {@link PaintList.begin}. */
  maskCount = 0;
  private probeList: Probe[] = [];
  private pictureList: Picture[] = [];
  private shapeData = new ArrayBuffer(SHAPE_INST_WORDS * 4 * 64);
  /** Shapes added since {@link PaintList.begin}. */
  shapeCount = 0;
  private readonly cmds: Command[] = [];
  private ranks: number[] | null = null;

  /** Starts a frame drawn with `settings`. */
  begin(settings: GlassSettings) {
    this.settings = settings;
    this.glass.clear();
    this.shapeCount = 0;
    this.cmds.length = 0;
    this.clip = Rect.EVERYTHING;
    this.opacity = 1;
    this.mask = 0;
    this.layer = 0;
    this.ranks = null;
    this.maskCount = 0;
    this.probeList = [];
    this.pictureList = [];
  }

  /** The pictures the frame draws, which {@link Command.picture} points into. */
  pictures(): readonly Picture[] {
    return this.pictureList;
  }

  /**
   * Draws `picture` in `rect` with `corner`, filling it as `fit` says: `cover` crops it to fill
   * the rectangle, `contain` shows all of it inside, and `fill` stretches it.
   */
  image(rect: Rect, corner: Corner, picture: Picture, fit: ImageFit = 'cover') {
    if (picture.width <= 0 || picture.height <= 0 || this.opacity <= 0.002) return;
    const { box, uv } = fitPicture(picture.width, picture.height, rect.width(), rect.height(), fit);
    const w = rect.width();
    const h = rect.height();
    const at = new Rect(vec2(rect.min.x + w * box[0], rect.min.y + h * box[1]), vec2(rect.min.x + w * box[2], rect.min.y + h * box[3]));
    const s = this.base(at, Color.WHITE, corner);
    s.uv = uv;
    s.kind = ShapeKind.IMAGE;
    let i = this.pictureList.indexOf(picture);
    if (i < 0) i = this.pictureList.push(picture) - 1;
    this.push(s, i);
  }

  /** Glass elements with a {@link Glass.statKey}, whose backdrop the renderer measures. */
  probes(): readonly Probe[] {
    return this.probeList;
  }

  /**
   * Draws the layers in `layers` from first to last, bottom to top. Commands keep the order they
   * were added in within a layer.
   */
  order(layers: readonly number[]) {
    this.ranks = [];
    layers.forEach((layer, rank) => (this.ranks![layer] = rank));
  }

  /** The commands in drawing order: by layer once {@link PaintList.order} was called, else as added. */
  commands(): readonly Command[] {
    const ranks = this.ranks;
    if (!ranks) return this.cmds;
    const rank = (c: Command) => ranks[c.layer] ?? -1;
    // Array.prototype.sort is stable, so each layer keeps its own order.
    return this.cmds.slice().sort((a, b) => rank(a) - rank(b));
  }
  /** The packed shapes, `shapeCount` of them. */
  shapes(): Float32Array {
    return new Float32Array(this.shapeData, 0, this.shapeCount * SHAPE_INST_WORDS);
  }
  /** The packed masks, `maskCount` of them. Mask number `n` is at index `n - 1`. */
  masks(): Float32Array {
    return new Float32Array(this.maskData, 0, this.maskCount * MASK_WORDS);
  }

  /**
   * Adds a mask and returns its number, for {@link PaintList.withMask}. Paint shows inside
   * `rect`, or outside with `invert`; `feather` fades its edges. The new mask is combined with
   * the current one, so content a widget masks for itself still fades at the edge of a scroll area.
   */
  addMask(rect: Rect, corner: Corner, invert = false, feather: Feather = {}): number {
    const s = this.settings.ppp;
    const [r, n] = Corner.resolve(corner, rect.size());
    this.maskData = fit(this.maskData, (this.maskCount + 1) * MASK_WORDS * 4);
    const at = this.maskCount * MASK_WORDS;
    new Float32Array(this.maskData).set([
      rect.min.x * s, rect.min.y * s, rect.max.x * s, rect.max.y * s, r.x * s, r.y * s, n, invert ? 1 : 0,
      (feather.left ?? 0) * s, (feather.top ?? 0) * s, (feather.right ?? 0) * s, (feather.bottom ?? 0) * s,
    ], at);
    new Uint32Array(this.maskData).set([this.mask, 0, 0, 0], at + 12);
    return ++this.maskCount;
  }

  /** Runs `f` with `mask` applied to everything it adds. */
  withMask(mask: number, f: () => void) {
    const old = this.mask;
    this.mask = mask;
    try {
      f();
    } finally {
      this.mask = old;
    }
  }

  /** Draws `icon` `size` points square, centered on `center`. */
  icon(center: Vec2, size: number, icon: Icon, color: Color) {
    if (!this.glyphs || color.a * this.opacity <= 0.002) return;
    if (!Rect.fromCenterSize(center, vec2(size, size)).intersects(this.clip)) return;
    const ppp = this.settings.ppp;
    const want = size * ppp;
    // Even pixel sizes, with a small residual scale while animating.
    const px = Math.max(Math.round(want / 2) * 2, 4);
    const e = this.glyphs.icon(icon, px);
    if (!e) return;
    const k = want / px;
    let minX = center.x * ppp - want / 2;
    let minY = center.y * ppp - want / 2;
    // At its rasterized size it sits on whole pixels, so it stays sharp.
    if (Math.abs(want - px) < 0.51) {
      minX = Math.round(minX);
      minY = Math.round(minY);
    }
    const s = this.base(Rect.EVERYTHING, color, null);
    const x0 = minX + e.offset[0] * k;
    const y0 = minY + e.offset[1] * k;
    s.rect = [x0, y0, x0 + e.size[0] * k, y0 + e.size[1] * k];
    s.uv = [...e.uv];
    s.kind = ShapeKind.GLYPH;
    this.push(s);
  }

  /** Draws `layout` with its top left at `position`. */
  text(position: Vec2, layout: TextLayout, color: Color) {
    this.textScaled(position, layout, color, 1, position);
  }

  /** Draws `layout` centered in `rect`, scaled by `scale` about the center. */
  textCentered(rect: Rect, layout: TextLayout, color: Color, scale = 1) {
    const c = rect.center();
    this.textScaled(vec2(c.x - layout.width / 2, c.y - layout.height / 2), layout, color, scale, c);
  }

  /**
   * Draws `layout` scaled about `origin`. It is rasterized close to its final size, so it stays
   * sharp while a control grows or shrinks.
   */
  textScaled(position: Vec2, layout: TextLayout, color: Color, scale: number, origin: Vec2) {
    if (!this.glyphs || color.a * this.opacity <= 0.002) return;
    const ppp = this.settings.ppp;
    const moving = Math.abs(scale - 1) > 1e-3;
    const want = layout.style.size * ppp * scale;
    // Half pixel steps, so a growing label reuses a few rasterized sizes.
    const px = moving ? Math.max(Math.round(want * 2), 2) * 0.5 : layout.style.size * ppp;
    const residual = moving ? want / px : 1;
    const e = this.glyphs.entry(layout, px, color.luma() < 0.5);
    if (!e) return;
    // Baselines sit on whole pixels at rest. While scaled, the label moves away from that same
    // place, so it lands exactly where it rests and never hops by a fraction of a pixel.
    const about = [origin.x * ppp, origin.y * ppp];
    const rest = [position.x * ppp, Math.round((position.y + layout.ascent) * ppp)];
    const at = moving ? [about[0]! + (rest[0]! - about[0]!) * scale, about[1]! + (rest[1]! - about[1]!) * scale] : rest;
    const minX = at[0]! + e.offset[0] * residual;
    const minY = at[1]! + e.offset[1] * residual;
    const s = this.base(Rect.EVERYTHING, color, null);
    s.rect = [minX, minY, minX + e.size[0] * residual, minY + e.size[1] * residual];
    s.uv = [...e.uv];
    s.kind = ShapeKind.GLYPH;
    this.push(s);
  }

  fill(rect: Rect, corner: Corner, color: Color) {
    this.push(this.base(rect, color, corner));
  }

  /**
   * Fills a rectangle with a linear gradient from `start` to `end`. `direction` is in coordinates
   * where the rectangle runs from 0 to 1, so `vec2(0, 1)` goes from top to bottom.
   */
  gradient(rect: Rect, corner: Corner, start: Color, end: Color, direction: Vec2) {
    const s = this.base(rect, start, corner);
    s.color2 = end.fade(this.opacity);
    s.uv = [direction.x, direction.y, 0, 0];
    this.push(s);
  }

  /** Draws the outline of a rectangle, centered on its edge. */
  stroke(rect: Rect, corner: Corner, width: number, color: Color) {
    const s = this.base(rect, color, corner);
    s.stroke = Math.max(width * this.settings.ppp, 0.75);
    this.push(s);
  }

  /** Draws a soft shadow of a rectangle, blurred by `softness` points. */
  shadow(rect: Rect, corner: Corner, softness: number, color: Color) {
    const s = this.base(rect, color, corner);
    s.soft = softness * this.settings.ppp;
    this.push(s);
  }

  /** Draws a line from `from` to `to` with round ends. */
  line(from: Vec2, to: Vec2, width: number, color: Color) {
    const s = this.base(new Rect(from, to), color, null);
    s.stroke = Math.max(width * 0.5 * this.settings.ppp, 0.35);
    s.kind = ShapeKind.LINE;
    this.push(s);
  }

  /**
   * Draws an arc with round ends around `center`. Angles are in radians, clockwise from the right.
   * The color runs from `startColor` to `endColor` along the arc.
   */
  arc(center: Vec2, radius: number, width: number, start: number, sweep: number, startColor: Color, endColor: Color) {
    const s = this.base(Rect.fromCenterSize(center, vec2(radius * 2, radius * 2)), startColor, null);
    s.color2 = endColor.fade(this.opacity);
    s.radius = [start, Math.min(Math.max(sweep, 0), Math.PI * 2)];
    s.stroke = width * 0.5 * this.settings.ppp;
    s.kind = ShapeKind.ARC;
    this.push(s);
  }

  /** Adds a glass element. */
  addGlass(g: Glass) {
    const before = this.glass.glassCount;
    this.glass.add(g, this.settings, this.opacity, this.clip, this.mask);
    if (this.glass.glassCount === before) return;
    this.cmds.push({ glass: true, index: before, layer: this.layer, picture: -1 });
    const first = g.shapes[0];
    if (g.statKey !== null && first) {
      const s = this.settings.ppp;
      const r = first.rect;
      this.probeList.push({ key: g.statKey, glass: before, rect: [r.min.x * s, r.min.y * s, r.max.x * s, r.max.y * s] });
    }
  }

  private base(rect: Rect, color: Color, corner: Corner | null): Shape {
    const s = this.settings.ppp;
    let radius: [number, number] = [0, 0];
    let power = 2;
    if (corner !== null) {
      const [r, n] = Corner.resolve(corner, rect.size());
      radius = [r.x * s, r.y * s];
      power = n;
    }
    const c = color.fade(this.opacity);
    return {
      rect: [rect.min.x * s, rect.min.y * s, rect.max.x * s, rect.max.y * s],
      uv: [0, 0, 0, 0],
      color: c,
      color2: c,
      radius,
      stroke: 0,
      soft: 0,
      clip: [this.clip.min.x * s, this.clip.min.y * s, this.clip.max.x * s, this.clip.max.y * s],
      kind: ShapeKind.RRECT,
      power,
    };
  }

  private push(s: Shape, picture = -1) {
    if (s.color.a <= 0 && s.color2.a <= 0) return;
    // Shapes entirely outside the clip draw nothing.
    const e = (s.kind === ShapeKind.RRECT ? s.soft * 2.5 : 0) + s.stroke;
    const [x0, y0, x1, y1] = s.rect;
    const c = s.clip;
    if (Math.max(x0, x1) + e < c[0] || Math.max(y0, y1) + e < c[1] || Math.min(x0, x1) - e > c[2] || Math.min(y0, y1) - e > c[3]) return;
    this.shapeData = fit(this.shapeData, (this.shapeCount + 1) * SHAPE_INST_WORDS * 4);
    const f = new Float32Array(this.shapeData);
    const at = this.shapeCount * SHAPE_INST_WORDS;
    f.set([...s.rect, ...s.uv, ...s.color.toArray(), ...s.color2.toArray(), ...s.radius, s.stroke, s.soft, ...c], at);
    const u = new Uint32Array(this.shapeData);
    u[at + SHAPE_INST_FIELD.kind] = s.kind;
    u[at + SHAPE_INST_FIELD.mask] = this.mask;
    f[at + SHAPE_INST_FIELD.power] = s.power;
    f[at + SHAPE_INST_FIELD.power + 1] = 0;
    this.cmds.push({ glass: false, index: this.shapeCount, layer: this.layer, picture });
    this.shapeCount++;
  }
}

// `buffer`, or a copy at least twice as large when it holds fewer than `need` bytes.
function fit(buffer: ArrayBuffer, need: number): ArrayBuffer {
  if (need <= buffer.byteLength) return buffer;
  const next = new ArrayBuffer(Math.max(need, buffer.byteLength * 2));
  new Uint8Array(next).set(new Uint8Array(buffer));
  return next;
}

interface Shape {
  rect: [number, number, number, number];
  uv: [number, number, number, number];
  color: Color;
  color2: Color;
  radius: [number, number];
  stroke: number;
  soft: number;
  clip: [number, number, number, number];
  kind: number;
  power: number;
}

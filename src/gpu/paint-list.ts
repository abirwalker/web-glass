/**
 * What a frame draws, in order: shapes and glass. Ported from rust-glass's `Painter` (paint.rs).
 * Shapes are packed in the shape shader's `Shape` layout, glass through {@link GlassList}.
 * Positions are in points; the list scales them to pixels.
 */
import { Color } from '../color.ts';
import { Rect, vec2, type Vec2 } from '../geometry.ts';
import { Corner, type Glass } from '../material.ts';
import { GlassList, type GlassSettings } from './glass-list.ts';

/** 32 bit words in one `Shape` of the shape shader: 112 bytes. */
export const SHAPE_INST_WORDS = 28;
/** Word offsets of the `Shape` fields. */
export const SHAPE_INST_FIELD = {
  rect: 0, uv: 4, color: 8, color2: 12, radius: 16, stroke: 18, soft: 19, clip: 20, kind: 24, mask: 25, power: 26,
} as const;
/** The shape kinds of the shader. */
export const ShapeKind = { RRECT: 0, GLYPH: 1, SPRITE: 2, IMAGE: 3, ARC: 4, LINE: 5 } as const;

/** One drawing command: shape or glass `index`. */
export interface Command {
  readonly glass: boolean;
  readonly index: number;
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
  private shapeData = new ArrayBuffer(SHAPE_INST_WORDS * 4 * 64);
  /** Shapes added since {@link PaintList.begin}. */
  shapeCount = 0;
  private readonly cmds: Command[] = [];

  /** Starts a frame drawn with `settings`. */
  begin(settings: GlassSettings) {
    this.settings = settings;
    this.glass.clear();
    this.shapeCount = 0;
    this.cmds.length = 0;
    this.clip = Rect.EVERYTHING;
    this.opacity = 1;
  }

  /** The commands in the order they were added. */
  commands(): readonly Command[] {
    return this.cmds;
  }
  /** The packed shapes, `shapeCount` of them. */
  shapes(): Float32Array {
    return new Float32Array(this.shapeData, 0, this.shapeCount * SHAPE_INST_WORDS);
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
    this.glass.add(g, this.settings, this.opacity, this.clip);
    if (this.glass.glassCount > before) this.cmds.push({ glass: true, index: before });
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

  private push(s: Shape) {
    if (s.color.a <= 0 && s.color2.a <= 0) return;
    // Shapes entirely outside the clip draw nothing.
    const e = (s.kind === ShapeKind.RRECT ? s.soft * 2.5 : 0) + s.stroke;
    const [x0, y0, x1, y1] = s.rect;
    const c = s.clip;
    if (Math.max(x0, x1) + e < c[0] || Math.max(y0, y1) + e < c[1] || Math.min(x0, x1) - e > c[2] || Math.min(y0, y1) - e > c[3]) return;
    const need = (this.shapeCount + 1) * SHAPE_INST_WORDS * 4;
    if (need > this.shapeData.byteLength) {
      const next = new ArrayBuffer(Math.max(need, this.shapeData.byteLength * 2));
      new Uint8Array(next).set(new Uint8Array(this.shapeData));
      this.shapeData = next;
    }
    const f = new Float32Array(this.shapeData);
    const at = this.shapeCount * SHAPE_INST_WORDS;
    f.set([...s.rect, ...s.uv, ...s.color.toArray(), ...s.color2.toArray(), ...s.radius, s.stroke, s.soft, ...c], at);
    const u = new Uint32Array(this.shapeData);
    u[at + SHAPE_INST_FIELD.kind] = s.kind;
    // Masks are not ported yet; 0 is none.
    u[at + SHAPE_INST_FIELD.mask] = 0;
    f[at + SHAPE_INST_FIELD.power] = s.power;
    f[at + SHAPE_INST_FIELD.power + 1] = 0;
    this.cmds.push({ glass: false, index: this.shapeCount });
    this.shapeCount++;
  }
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

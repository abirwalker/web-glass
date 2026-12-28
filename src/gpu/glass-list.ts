/**
 * Glass elements packed for the GPU, ported from rust-glass's `Painter::glass` (paint.rs). The
 * layouts match the `Glass` and `GShape` structs of the glass shader, word for word.
 */
import { Color } from '../color.ts';
import { lerp, Rect, Vec2 } from '../geometry.ts';
import { Corner, type Glass } from '../material.ts';
import { DEFAULT_GLASS_TINT } from '../theme.ts';

/** 32 bit words in one `Glass` of the shader: 208 bytes. */
export const GLASS_WORDS = 52;
/** 32 bit words in one `GShape` of the shader: 48 bytes. */
export const SHAPE_WORDS = 12;

/** Word offsets of the `Glass` fields read on the CPU, such as by the pass planner. */
export const GLASS_FIELD = {
  bounds: 0, clip: 4, tint: 8, shapeStart: 12, shapeCount: 13, fuse: 15,
  innerAmount: 16, innerHeight: 17, outerAmount: 18, dispersion: 20, magnify: 22, pinch: 36,
  shadowRadius: 41, shadowY: 42,
} as const;
/** Word offsets of the `GShape` fields read on the CPU. */
export const SHAPE_FIELD = { center: 0, half: 2 } as const;

/** The global settings a glass element is drawn with. */
export interface GlassSettings {
  /** Physical pixels per point. */
  ppp: number;
  /** The theme's glass tint, from 0 (clearest) to 1. */
  glassTint: number;
  reduceTransparency: boolean;
  increaseContrast: boolean;
}

/** Glass elements in draw order, packed into the shader's layouts. */
export class GlassList {
  private glassData = new ArrayBuffer(GLASS_WORDS * 4 * 8);
  private shapeData = new ArrayBuffer(SHAPE_WORDS * 4 * 8);
  /** Elements added since the last {@link GlassList.clear}. */
  glassCount = 0;
  /** Shapes of those elements. */
  shapeCount = 0;

  clear() {
    this.glassCount = 0;
    this.shapeCount = 0;
  }

  /** The packed elements, `glassCount` of them. */
  glasses(): Float32Array {
    return new Float32Array(this.glassData, 0, this.glassCount * GLASS_WORDS);
  }
  /** The packed shapes, `shapeCount` of them. */
  shapes(): Float32Array {
    return new Float32Array(this.shapeData, 0, this.shapeCount * SHAPE_WORDS);
  }

  /**
   * Adds a glass element. `opacity` is that of the layer it is drawn in,
   * `clip` a rectangle in points outside which nothing is drawn, and `mask`
   * the number of a mask of the paint list, 0 for none.
   */
  add(g: Glass, settings: GlassSettings, opacity = 1, clip: Rect = Rect.EVERYTHING, mask = 0) {
    if (g.presence <= 0.001 || g.shapes.length === 0 || opacity <= 0.001) return;
    const s = settings.ppp;
    const m = g.material;
    // The setting runs from clear over the preset to fully tinted.
    const setting = Math.min(Math.max(settings.glassTint, 0), 1);
    const preset = DEFAULT_GLASS_TINT;
    const frost = Math.max((setting - preset) / (1 - preset), 0) * m.glassTintResponse;
    const clear = Math.max((preset - setting) / preset, 0) * m.glassTintResponse;
    const solidUi = settings.reduceTransparency ? m.glassTintResponse : 0;
    const presence = g.presence * opacity;

    const start = this.shapeCount;
    this.reserve(g.shapes.length);
    const shapes = new Float32Array(this.shapeData);
    let minHalf = Infinity;
    for (const sh of g.shapes) {
      const size = sh.rect.size().max(Vec2.splat(0.5));
      const [rad, n] = Corner.resolve(sh.corner, size);
      const c = sh.rect.center();
      minHalf = Math.min(minHalf, Math.min(size.x, size.y) * 0.5);
      let tint = sh.tint ?? m.tint ?? Color.TRANSPARENT;
      // Do not let a missing tint drag neighbours towards black.
      if (tint.a <= 0) tint = (m.tint ?? Color.WHITE).alpha(0);
      shapes.set([c.x * s, c.y * s, size.x * 0.5 * s, size.y * 0.5 * s, rad.x * s, rad.y * s, n, 0, ...tint.toArray()],
        this.shapeCount * SHAPE_WORDS);
      this.shapeCount++;
    }

    // The curved part cannot be wider than the element, and the bend scales
    // with it so small controls keep the same look.
    const maxDepth = minHalf * 0.98;
    const k = Math.min(maxDepth / Math.max(m.depth, 0.1), 1);
    const depth = m.depth * k;
    const refraction = m.refraction * Math.max(k, 0.35) * presence;

    const d = g.darkness;
    let lo = lerp(m.lightRange[0], m.darkRange[0], d);
    let hi = lerp(m.lightRange[1], m.darkRange[1], d);
    const solid = Math.max(solidUi * 0.9, frost * 0.72);
    const target = lerp(0.97, 0.13, d);
    if (!m.tint) {
      lo *= 1 - 0.05 * clear;
      hi = lerp(hi, 1, 0.25 * clear);
    }
    // The frost setting moves from clear to fully tinted.
    if (!m.tint || m.tintFollow > 0.5) {
      lo = lerp(lo, target, solid);
      hi = lerp(hi, lerp(1, 0.18, d), solid);
    }
    const blur = m.blur * (1 + frost * 1.5) * (1 - 0.62 * clear) + 12 * solidUi;
    const bounds = g.bounds();
    const grow = m.shadowRadius * 2 + Math.abs(m.shadowY) + 3;
    const shadow = Math.min(m.shadow * (1 + g.shadowBoost), 0.6);
    // Stronger edges, except on glass that has no edge at all.
    const hc = settings.increaseContrast && m.rim > 0 ? 0.5 : 0;
    const c = bounds.center();
    // The light of a press covers small controls and stays a spot on large ones.
    const glowAt = g.glowAt?.position ?? c;
    const glow = g.glowAt?.strength ?? 0;
    const glowRadius = Math.min(Math.max(Math.max(bounds.width(), bounds.height()) * 0.5, 22), 70);
    const px = (r: Rect) => [r.min.x * s, r.min.y * s, r.max.x * s, r.max.y * s];

    this.reserveGlass();
    const at = this.glassCount * GLASS_WORDS;
    const f = new Float32Array(this.glassData);
    const u = new Uint32Array(this.glassData);
    f.set(px(bounds.expand(grow + g.fuse * 0.3)), at);
    f.set(px(clip), at + 4);
    f.set([m.sideways, m.cornerDispersion, d, m.tintFollow], at + 8);
    u[at + 12] = start;
    u[at + 13] = g.shapes.length;
    u[at + 14] = mask;
    f.set([
      g.fuse * s,
      refraction * s, depth * s, m.outerRefraction * k * presence * s, m.outerDepth * k * s,
      m.dispersion, blur * s * Math.sqrt(presence), lerp(1, m.magnify, presence), presence,
      lo, hi, m.saturation, g.lightBend,
      Math.min(m.rim * lerp(1, 0.72, d), 1), m.rimWidth * Math.max(s, 1), Math.min(m.darkEdge + hc, 0.9), m.lightSpill * presence,
      m.innerGlow * lerp(1, 0.6, d), m.innerShadow, g.brightness, m.rimBase,
      m.pinch * k * presence * s, m.pinchWidth * k * s, c.x * s, c.y * s,
      shadow * presence, m.shadowRadius * s, m.shadowY * s, m.shadowTint,
      glowAt.x * s, glowAt.y * s, glow * presence, glowRadius * s,
      // The inside drawn at half resolution: not ported yet, so empty.
      0, 0, 0, 0,
    ], at + 15);
    this.glassCount++;
  }

  private reserve(shapes: number) {
    const need = (this.shapeCount + shapes) * SHAPE_WORDS * 4;
    if (need > this.shapeData.byteLength) this.shapeData = grown(this.shapeData, need);
  }

  private reserveGlass() {
    const need = (this.glassCount + 1) * GLASS_WORDS * 4;
    if (need > this.glassData.byteLength) this.glassData = grown(this.glassData, need);
  }
}

function grown(buffer: ArrayBuffer, need: number): ArrayBuffer {
  const next = new ArrayBuffer(Math.max(need, buffer.byteLength * 2));
  new Uint8Array(next).set(new Uint8Array(buffer));
  return next;
}

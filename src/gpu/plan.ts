/**
 * Splits a frame's glass into passes, after rust-glass's `Renderer::plan_into` (gpu/mod.rs).
 * Before each pass, everything drawn so far becomes the backdrop again, so glass refracts the
 * glass below it. Glass that overlaps nothing drawn before it moves to an earlier pass, so a
 * screen of separate controls needs only one.
 *
 * Positions are in pixels, read from the packed list. There are no shapes yet, so the backdrop
 * image is everything below the first pass.
 */
import { GLASS_FIELD, GLASS_WORDS, SHAPE_FIELD, SHAPE_WORDS } from './glass-list.ts';

const TILE = 8;
// rust-glass's limit; glass past it shares the last pass and sees only what is below that.
const MAX_PASSES = 64;

export interface Plan {
  /** Glass indices in draw order: by pass, and in list order within a pass. */
  readonly order: readonly number[];
  /** The part of {@link Plan.order} each pass draws. */
  readonly passes: readonly { readonly start: number; readonly count: number }[];
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** Highest pass that has drawn into each tile (plus one), and the pass whose shadow covers it. */
class Grid {
  private readonly w: number;
  private readonly h: number;
  private readonly drawn: Uint8Array;
  private readonly shade: Uint8Array;

  constructor(width: number, height: number) {
    this.w = Math.ceil(width / TILE);
    this.h = Math.ceil(height / TILE);
    this.drawn = new Uint8Array(this.w * this.h);
    this.shade = new Uint8Array(this.w * this.h);
  }

  query(b: Box): number {
    let m = 0;
    this.each(b, i => { m = Math.max(m, this.drawn[i]!, this.shade[i]!); });
    return m;
  }
  mark(b: Box, v: number) {
    this.each(b, i => { this.drawn[i] = Math.max(this.drawn[i]!, v); });
  }
  shadow(b: Box, v: number) {
    this.each(b, i => { this.shade[i] = Math.max(this.shade[i]!, v); });
  }

  private each(b: Box, f: (i: number) => void) {
    const x0 = Math.min(Math.max(Math.floor(b[0] / TILE), 0), this.w);
    const y0 = Math.min(Math.max(Math.floor(b[1] / TILE), 0), this.h);
    const x1 = Math.min(Math.max(Math.ceil(b[2] / TILE), 0), this.w);
    const y1 = Math.min(Math.max(Math.ceil(b[3] / TILE), 0), this.h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f(y * this.w + x);
  }
}

const intersect = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const empty = (b: Box) => b[2] <= b[0] || b[3] <= b[1];

/** Plans `count` packed glass elements over a screen of `width` × `height` pixels. */
export function plan(glasses: Float32Array, shapes: Float32Array, count: number, width: number, height: number): Plan {
  const u = new Uint32Array(glasses.buffer, glasses.byteOffset, glasses.length);
  const grid = new Grid(width, height);
  const screen: Box = [0, 0, width, height];
  const byPass: number[][] = [];
  for (let i = 0; i < count; i++) {
    const at = i * GLASS_WORDS;
    const clip = intersect(Array.from(glasses.subarray(at + GLASS_FIELD.clip, at + GLASS_FIELD.clip + 4)) as Box, screen);
    const bounds = intersect(Array.from(glasses.subarray(at + GLASS_FIELD.bounds, at + GLASS_FIELD.bounds + 4)) as Box, clip);
    // The body is the union of the shapes, grown by a pixel for the edge's antialiasing.
    const body: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const start = u[at + GLASS_FIELD.shapeStart]!;
    for (let s = start; s < start + u[at + GLASS_FIELD.shapeCount]!; s++) {
      const cx = shapes[s * SHAPE_WORDS + SHAPE_FIELD.center]!;
      const cy = shapes[s * SHAPE_WORDS + SHAPE_FIELD.center + 1]!;
      const hx = shapes[s * SHAPE_WORDS + SHAPE_FIELD.half]!;
      const hy = shapes[s * SHAPE_WORDS + SHAPE_FIELD.half + 1]!;
      body[0] = Math.min(body[0], cx - hx);
      body[1] = Math.min(body[1], cy - hy);
      body[2] = Math.max(body[2], cx + hx);
      body[3] = Math.max(body[3], cy + hy);
    }
    const b = intersect([body[0] - 1, body[1] - 1, body[2] + 1, body[3] + 1], clip);
    if (empty(b) || empty(bounds)) continue;
    const level = Math.min(grid.query(b), MAX_PASSES - 1);
    // Later glass in the visible part of this shadow goes in this pass or later, to stay on top of it.
    const grow = glasses[at + GLASS_FIELD.shadowRadius]! * 0.55;
    const shadow: Box = [body[0] - grow, body[1] - grow, body[2] + grow, body[3] + grow + glasses[at + GLASS_FIELD.shadowY]!];
    grid.shadow(intersect(shadow, clip), level);
    grid.mark(b, level + 1);
    (byPass[level] ??= []).push(i);
  }
  const order: number[] = [];
  const passes: { start: number; count: number }[] = [];
  for (const list of byPass) {
    if (!list) continue;
    passes.push({ start: order.length, count: list.length });
    order.push(...list);
  }
  return { order, passes };
}

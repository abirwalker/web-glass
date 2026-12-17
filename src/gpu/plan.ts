/**
 * Splits a frame into passes, after rust-glass's `Renderer::plan_into` (gpu/mod.rs). Before each
 * pass with glass, everything drawn so far becomes the backdrop again, so glass refracts what is
 * below it, other glass included. Commands that overlap nothing drawn before them move to an
 * earlier pass, so a screen of separate controls needs only one.
 *
 * Pass 0 holds shapes drawn straight over the backdrop image; glass starts at pass 1. A shape
 * over glass joins that glass's pass after it, and glass over that shape waits for the next.
 * Positions are in pixels, read from the packed lists.
 */
import { GLASS_FIELD, GLASS_WORDS, SHAPE_FIELD, SHAPE_WORDS } from './glass-list.ts';
import { SHAPE_INST_FIELD, SHAPE_INST_WORDS, ShapeKind, type Command } from './paint-list.ts';

const TILE = 8;
// rust-glass's limit; commands past it share the last pass and see only what is below that.
const MAX_PASSES = 64;

/** Consecutive commands of one kind in a pass, drawn as one instanced draw. */
export interface Run {
  readonly glass: boolean;
  /** The picture its shapes sample, in {@link PaintList.pictures}, or -1. One per run, as it is bound once a draw. */
  readonly picture: number;
  /** Into {@link Plan.shapeOrder} or {@link Plan.glassOrder}. */
  readonly start: number;
  readonly count: number;
}

export interface Plan {
  /** Shape indices in draw order. */
  readonly shapeOrder: readonly number[];
  /** Glass indices in draw order. */
  readonly glassOrder: readonly number[];
  /** The passes that draw anything, in order. */
  readonly passes: readonly { readonly runs: readonly Run[]; readonly hasGlass: boolean }[];
}

/** The packed frame the planner reads. */
export interface PlanInput {
  readonly commands: readonly Command[];
  /** Shapes, in the shape shader's layout. */
  readonly shapes: Float32Array;
  /** Glass elements, in the glass shader's layout. */
  readonly glasses: Float32Array;
  /** The shapes of the glass elements. */
  readonly glassShapes: Float32Array;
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

  query(b: Box): [drawn: number, shade: number] {
    let d = 0;
    let s = 0;
    this.each(b, i => {
      d = Math.max(d, this.drawn[i]!);
      s = Math.max(s, this.shade[i]!);
    });
    return [d, s];
  }
  mark(b: Box, v: number) {
    this.each(b, i => { this.drawn[i] = Math.max(this.drawn[i]!, v); });
  }
  shadow(b: Box, v: number) {
    if (empty(b)) return;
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
const box = (f: Float32Array, at: number): Box => [f[at]!, f[at + 1]!, f[at + 2]!, f[at + 3]!];

/** Plans a frame over a screen of `width` × `height` pixels. */
export function plan(input: PlanInput, width: number, height: number): Plan {
  const { shapes, glasses, glassShapes } = input;
  const shapeKinds = new Uint32Array(shapes.buffer, shapes.byteOffset, shapes.length);
  const glassWords = new Uint32Array(glasses.buffer, glasses.byteOffset, glasses.length);
  const grid = new Grid(width, height);
  const screen: Box = [0, 0, width, height];
  // The commands of each pass, in the order they were added.
  const byPass: Command[][] = [];

  for (const cmd of input.commands) {
    if (!cmd.glass) {
      const at = cmd.index * SHAPE_INST_WORDS;
      const r = box(shapes, at + SHAPE_INST_FIELD.rect);
      const kind = shapeKinds[at + SHAPE_INST_FIELD.kind]!;
      const e = (kind === ShapeKind.RRECT || kind === ShapeKind.ARC ? shapes[at + SHAPE_INST_FIELD.soft]! * 2.5 : 0)
        + shapes[at + SHAPE_INST_FIELD.stroke]! + 1;
      const extent: Box = [Math.min(r[0], r[2]) - e, Math.min(r[1], r[3]) - e, Math.max(r[0], r[2]) + e, Math.max(r[1], r[3]) + e];
      const b = intersect(intersect(extent, box(shapes, at + SHAPE_INST_FIELD.clip)), screen);
      if (empty(b)) continue;
      const [drawn, shade] = grid.query(b);
      const level = Math.min(Math.max(drawn - 1, shade, 0), MAX_PASSES - 1);
      grid.mark(b, level + 1);
      (byPass[level] ??= []).push(cmd);
      continue;
    }
    const at = cmd.index * GLASS_WORDS;
    const clip = intersect(box(glasses, at + GLASS_FIELD.clip), screen);
    const bounds = intersect(box(glasses, at + GLASS_FIELD.bounds), clip);
    // The body is the union of the shapes, grown by a pixel for the edge's antialiasing.
    const body: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const start = glassWords[at + GLASS_FIELD.shapeStart]!;
    for (let s = start; s < start + glassWords[at + GLASS_FIELD.shapeCount]!; s++) {
      const cx = glassShapes[s * SHAPE_WORDS + SHAPE_FIELD.center]!;
      const cy = glassShapes[s * SHAPE_WORDS + SHAPE_FIELD.center + 1]!;
      const hx = glassShapes[s * SHAPE_WORDS + SHAPE_FIELD.half]!;
      const hy = glassShapes[s * SHAPE_WORDS + SHAPE_FIELD.half + 1]!;
      body[0] = Math.min(body[0], cx - hx);
      body[1] = Math.min(body[1], cy - hy);
      body[2] = Math.max(body[2], cx + hx);
      body[3] = Math.max(body[3], cy + hy);
    }
    const b = intersect([body[0] - 1, body[1] - 1, body[2] + 1, body[3] + 1], clip);
    if (empty(b) || empty(bounds)) continue;
    const [drawn, shade] = grid.query(b);
    const level = Math.min(Math.max(drawn, shade, 1), MAX_PASSES - 1);
    // Later commands in the visible part of this shadow go in this pass or later, to stay on top of it.
    const grow = glasses[at + GLASS_FIELD.shadowRadius]! * 0.55;
    const shadow: Box = [body[0] - grow, body[1] - grow, body[2] + grow, body[3] + grow + glasses[at + GLASS_FIELD.shadowY]!];
    grid.shadow(intersect(shadow, clip), level);
    grid.mark(b, level + 1);
    (byPass[level] ??= []).push(cmd);
  }

  const shapeOrder: number[] = [];
  const glassOrder: number[] = [];
  const passes: { runs: Run[]; hasGlass: boolean }[] = [];
  for (const list of byPass) {
    if (!list) continue;
    const runs: Run[] = [];
    for (const cmd of list) {
      const order = cmd.glass ? glassOrder : shapeOrder;
      const last = runs[runs.length - 1];
      // Shapes that sample no picture run with any picture's shapes, as they ignore the binding.
      const picture = cmd.picture;
      if (last && last.glass === cmd.glass && (picture < 0 || last.picture < 0 || last.picture === picture)) {
        runs[runs.length - 1] = { ...last, count: last.count + 1, picture: Math.max(last.picture, picture) };
      } else runs.push({ glass: cmd.glass, start: order.length, count: 1, picture });
      order.push(cmd.index);
    }
    passes.push({ runs, hasGlass: runs.some(r => r.glass) });
  }
  return { shapeOrder, glassOrder, passes };
}

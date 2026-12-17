/**
 * Checkbox and radio buttons, after rust-glass's widgets/checkbox.rs. The box is a small glass
 * well that fills with the accent color, and swells under a press like a button. On a glass
 * surface it is a fill, as glass on glass muddies both.
 */
import { newKey, type Adapter } from '../adapt.ts';
import { Spring, tuning } from '../animation.ts';
import type { Color } from '../color.ts';
import { Rect, vec2, Vec2 } from '../geometry.ts';
import { Corner, Glass } from '../material.ts';
import type { Surface, Theme } from '../theme.ts';
import { Press, type PressFrame } from './press.ts';
import { motionTuning } from './thumb.ts';

/** Side of the box, in points. */
export const CHECK_BOX = 22;
/** Height of a checkbox or radio row, in points. */
export const CHECK_ROW = 28;
/** Gap between the box and its label, in points. */
export const CHECK_GAP = 9;

/** What to draw for a box this frame: a fill or glass, then the mark over it. */
export interface CheckFrame {
  readonly box: Rect;
  readonly corner: Corner;
  readonly fill: Color | null;
  readonly glass: Glass | null;
  /** Strokes of the check mark drawn so far, for a checkbox. */
  readonly tick: readonly (readonly [Vec2, Vec2])[];
  /** The dot of a radio button, or `null`. */
  readonly dot: Rect | null;
  /** Opacity of the dot. */
  readonly dotAlpha: number;
  readonly moving: boolean;
}

// One box with its press and its on animation.
class CheckState {
  readonly press = new Press();
  readonly key = newKey();
  readonly on: Spring;
  rect = Rect.NOTHING;
  constructor(on: boolean) {
    this.on = new Spring(on ? 1 : 0);
  }
  down(p: Vec2) {
    this.press.down(p);
  }
  move(p: Vec2, inside: boolean) {
    this.press.move(p, inside);
  }
  up(p: Vec2, inside: boolean) {
    this.press.up();
    this.press.move(p, inside);
  }
  step(row: Rect, on: boolean, response: number, damping: number, theme: Theme, dt: number): { gel: PressFrame; t: number; box: Rect; moving: boolean } {
    this.rect = row;
    const gel = this.press.frame(row, theme, dt, 0.8);
    const moving = this.on.step(on ? 1 : 0, motionTuning(theme, tuning(response, damping)), dt) || gel.moving;
    const box = Rect.fromCenterSize(vec2(row.min.x + CHECK_BOX * 0.5, row.center().y), Vec2.splat(CHECK_BOX * (1 + 0.12 * gel.amount)));
    return { gel, t: this.on.value, box, moving };
  }
}

// The well: a fill on glass, else glass tinted with the accent as it turns on.
function face(state: CheckState, gel: PressFrame, box: Rect, corner: Corner, t: number, theme: Theme, surface: Surface, adapter: Adapter | null) {
  const k = Math.min(Math.max(t, 0), 1);
  if (surface.isGlass) return { fill: surface.strongFillColor().lerp(theme.accent, k), glass: null };
  const m = theme.regular;
  const g = Glass.of(box, corner, {
    ...m, refraction: 8, depth: 7, shadow: m.shadow * 0.8, shadowRadius: 6, shadowY: 2, darkEdge: 0.24, tint: theme.accent.alpha(0.92 * k),
  });
  adapter?.prepare(state.key, g, true);
  g.brightness = 0.02 * Math.max(gel.amount, 0);
  g.glowAt = gel.glow;
  return { fill: null, glass: g };
}

export class Checkbox {
  on: boolean;
  label: string;
  private readonly state: CheckState;

  constructor(label: string, on = false) {
    this.label = label;
    this.on = on;
    this.state = new CheckState(on);
  }

  toggle() {
    this.on = !this.on;
  }

  /** The pointer went down at `p` on the row. */
  press(p: Vec2) {
    this.state.down(p);
  }
  /** The pointer moved to `p`; `inside` tells if it is over the row and nothing else holds it. */
  pointer(p: Vec2, inside: boolean) {
    this.state.move(p, inside);
  }
  release(p: Vec2, inside: boolean) {
    this.state.up(p, inside);
  }

  /** Steps the box for `row`, the rectangle of the box and its label. */
  frame(row: Rect, theme: Theme, surface: Surface, dt: number, adapter: Adapter | null = null): CheckFrame {
    const corner = Corner.radius(7);
    const s = this.state.step(row, this.on, 0.32, 0.62, theme, dt);
    const { fill, glass } = face(this.state, s.gel, s.box, corner, s.t, theme, surface, adapter);
    // The tick is drawn stroke by stroke: down to the corner, then up.
    const k = Math.min(Math.max(s.t * 1.1, 0), 1);
    const c = s.box.center();
    const p0 = c.add(vec2(-5, 0.4));
    const p1 = c.add(vec2(-1.5, 4));
    const p2 = c.add(vec2(5.2, -4));
    const tick: [Vec2, Vec2][] = [];
    if (k > 0.02) {
      tick.push([p0, p0.lerp(p1, Math.min(k / 0.4, 1))]);
      const b = Math.min(Math.max((k - 0.4) / 0.6, 0), 1);
      if (b > 0) tick.push([p1, p1.lerp(p2, b)]);
    }
    return { box: s.box, corner, fill, glass, tick, dot: null, dotAlpha: 0, moving: s.moving };
  }
}

/** Radio buttons: one choice of several, each a row with its label. */
export class RadioGroup {
  selected: number;
  readonly labels: readonly string[];
  private readonly states: CheckState[];

  constructor(labels: readonly string[], selected = 0) {
    this.labels = labels;
    this.selected = selected;
    this.states = labels.map((_, i) => new CheckState(i === selected));
  }

  press(i: number, p: Vec2) {
    this.states[i]?.down(p);
  }
  pointer(i: number, p: Vec2, inside: boolean) {
    this.states[i]?.move(p, inside);
  }
  release(i: number, p: Vec2, inside: boolean) {
    this.states[i]?.up(p, inside);
  }

  /** Steps the button of choice `i` for `row`. */
  frame(i: number, row: Rect, theme: Theme, surface: Surface, dt: number, adapter: Adapter | null = null): CheckFrame {
    const state = this.states[i]!;
    const s = state.step(row, this.selected === i, 0.34, 0.55, theme, dt);
    const { fill, glass } = face(state, s.gel, s.box, Corner.CAPSULE, s.t, theme, surface, adapter);
    const dot = Rect.fromCenterSize(s.box.center(), Vec2.splat(Math.max(8.5 * s.t, 0)));
    return { box: s.box, corner: Corner.CAPSULE, fill, glass, tick: [], dot, dotAlpha: Math.min(Math.max(s.t, 0), 1), moving: s.moving };
  }
}

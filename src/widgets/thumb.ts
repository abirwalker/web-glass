/**
 * The thumb of sliders, switches, segmented controls and the tab bar: an opaque knob that lifts
 * into a clear lens and changes shape with acceleration. Ported from rust-glass's widgets/thumb.rs.
 */
import { POINTS, Spring, tuning, type Tuning } from '../animation.ts';
import type { Color } from '../color.ts';
import { lerp, Rect, vec2, type Vec2 } from '../geometry.ts';
import { Corner, Glass, Material } from '../material.ts';
import type { Theme } from '../theme.ts';

/** Pulls `distance` past an end back towards it, so it never goes past `limit`. */
export function rubberBand(distance: number, limit: number): number {
  const a = Math.abs(distance) * 0.55;
  return Math.sign(distance) * (1 - 1 / (a / limit + 1)) * limit;
}

/** Returns `t` as it is, or a short calm version of it when the theme reduces motion. */
export function motionTuning(theme: Theme, t: Tuning): Tuning {
  return theme.reduceMotion ? tuning(Math.min(t.response, 0.25), 1) : t;
}

/** How a droplet gives way to acceleration. */
export interface ThumbFlex {
  /** Smooths the acceleration. */
  readonly chase: Tuning;
  /** Change of the height at the limit. */
  readonly amount: number;
  /** Acceleration that reaches three quarters of the limit, in 1000 points per second squared. */
  readonly at: number;
  /** Part of the change the width takes on. 1 keeps the area. */
  readonly width: number;
  /** How the lens sinks back into the knob once it is home. */
  readonly settle: Tuning;
}

export const ThumbFlex = {
  /** Thumbs, fitted to the reference footage. */
  THUMB: Object.freeze<ThumbFlex>({ chase: tuning(0.628, 0.5), amount: 0.159, at: 2.4, width: 1, settle: tuning(0.36, 0.76) }),
  /** The blob of a tab bar: it stretches wide as it lands and settles without a wobble. */
  BLOB: Object.freeze<ThumbFlex>({ chase: tuning(0.42, 0.9), amount: 0.16, at: 2.3, width: 1, settle: tuning(0.2, 0.95) }),

  /**
   * Returns the flex for a material of `liquidity` (see {@link Material.liquidity}). 0.5 keeps
   * it as it is, 0 makes it rigid, 1 stretches more and wobbles longer.
   */
  liquid(flex: ThumbFlex, liquidity: number): ThumbFlex {
    const l = Math.min(Math.max(liquidity, 0), 1);
    if (l <= 0.5) {
      const t = l / 0.5;
      return { ...flex, amount: flex.amount * t, chase: tuning(lerp(0.25, flex.chase.response, t), lerp(1, flex.chase.damping, t)) };
    }
    const t = (l - 0.5) / 0.5;
    return {
      ...flex,
      amount: flex.amount * (1 + 0.6 * t),
      chase: tuning(flex.chase.response * (1 + 1.4 * t), flex.chase.damping * (1 - 0.35 * t)),
    };
  },
};

/** What a thumb looks like this frame. */
export interface ThumbFrame {
  readonly size: Vec2;
  /** Size without the stretch. */
  readonly base: Vec2;
  readonly lift: number;
  /** Extra rotation of the light while moving, radians. */
  readonly bend: number;
  /** Still animating: draw another frame. */
  readonly moving: boolean;
  /** Not moving and not lifted. */
  readonly atRest: boolean;
}

/** State of a thumb. Positions are relative to the control, so moving the control does not move the thumb inside it. */
export class Thumb {
  /** Center along the axis of travel, from the left edge of the control. */
  readonly pos = new Spring();
  readonly lift = new Spring();
  // Follows the velocity; its own rate of change is the smoothed acceleration that shapes the drop.
  private readonly chase = new Spring();

  /** Moves towards `target`. `raised` keeps the droplet lifted. `rest` and `lifted` are its sizes. */
  step(theme: Theme, dt: number, target: number, follow: Tuning, raised: boolean, rest: Vec2, lifted: Vec2): ThumbFrame {
    // Larger controls travel further for the same feel.
    const k = Math.min(Math.max(rest.y / 24, 1), 3);
    const flex = ThumbFlex.liquid({ ...ThumbFlex.THUMB, at: ThumbFlex.THUMB.at * k }, theme.lens.liquidity);
    return this.stepFlex(theme, dt, target, follow, raised, rest, lifted, flex);
  }

  stepFlex(theme: Theme, dt: number, target: number, follow: Tuning, raised: boolean, rest: Vec2, lifted: Vec2, flex: ThumbFlex): ThumbFrame {
    let moving = this.pos.stepWithin(target, motionTuning(theme, follow), dt, POINTS);
    // Stay up until nearly home.
    const far = Math.abs(this.pos.value - target) > rest.x * 0.18;
    const up = raised || (far && this.lift.value > 0.3);
    moving = this.lift.step(up ? 1 : 0, motionTuning(theme, up ? tuning(0.27, 0.72) : flex.settle), dt) || moving;
    const lift = Math.max(this.lift.value, 0);
    const base = rest.lerp(lifted, lift);
    // The chase is a speed in points per second and shows only through its rate of change, as a
    // stretch. It stops once what is left of it changes the size by less than its precision.
    const stretch = Math.max(base.x, base.y) * flex.amount / (flex.at * 1000) * (0.2 + 0.8 * Math.min(lift, 1));
    const rate = (2 * Math.PI) / Math.max(flex.chase.response, 0.01);
    const precision = POINTS / Math.max(stretch * rate, 1e-6);
    moving = this.chase.stepWithin(this.pos.velocity, flex.chase, dt, precision) || moving;
    const u = this.chase.velocity / 1000;
    const s = theme.reduceMotion ? 0 : flex.amount * Math.tanh(u / flex.at);
    const w = 1 + s * (0.2 + 0.8 * Math.min(lift, 1));
    return {
      size: vec2(base.x * Math.pow(w, flex.width), base.y / w),
      base,
      lift,
      bend: Math.min(Math.max(this.pos.velocity / 1800, -0.35), 0.35),
      moving,
      atRest: !moving && !raised,
    };
  }
}

/** Where the thumb is drawn: on whole pixels once it rests, so the knob stays sharp. */
export function thumbRect(center: Vec2, frame: ThumbFrame, ppp: number): Rect {
  const r = Rect.fromCenterSize(center, frame.size);
  return frame.atRest ? r.snap(ppp) : r;
}

/** Glass of a droplet: solid knob at rest, clear lens when lifted. `k` is the scale of the control. */
export function thumbGlass(theme: Theme, rect: Rect, frame: ThumbFrame, knob: Color, k: number): Glass {
  const base = Material.scaled(theme.lens, k);
  // Less clear glass: a light veil and a calmer bend.
  const veil = theme.tintAboveDefault() * 0.75;
  const lens: Material = {
    ...base,
    lightRange: [lerp(base.lightRange[0], 0.62, veil), base.lightRange[1]],
    darkRange: [lerp(base.darkRange[0], 0.3, veil), base.darkRange[1]],
    refraction: base.refraction * (1 - 0.35 * veil),
    dispersion: base.dispersion * (1 - 0.6 * veil),
  };
  const rest: Material = {
    ...lens,
    refraction: 0,
    outerRefraction: 0,
    dispersion: 0,
    blur: 9,
    innerGlow: 0,
    innerShadow: 0,
    darkEdge: 0,
    rim: 1,
    rimBase: 0.3,
    rimWidth: 0.6 * Math.sqrt(Math.max(k, 1)),
    lightSpill: 0,
    shadow: 0.15,
    shadowRadius: 9 * k,
    shadowY: 2.5 * k,
    shadowTint: 0,
    tint: knob,
    tintFollow: 0,
  };
  const t = Math.min(Math.max(frame.lift, 0), 1);
  const m: Material = {
    ...Material.lerp(rest, lens, t),
    // The knob turns clear early in the lift, the lens keeps growing after.
    tint: knob.fade(Math.pow(Math.max(1 - t * 1.35, 0), 1.2)),
    tintFollow: 0,
    blur: lerp(9, lens.blur, Math.min(t * 1.1, 1)),
  };
  const g = Glass.of(rect, Corner.CAPSULE, m);
  g.lightBend = frame.bend;
  g.darkness = theme.dark ? 1 : 0;
  return g;
}

/**
 * Springs. Everything that moves in the framework runs on a spring, so a
 * motion can be interrupted or retargeted at any time without a jump.
 *
 * Most code animates through `Context.animate`, which stores the spring for
 * you. Use {@link Spring} directly when you keep the state yourself.
 */
import { Rect, Vec2, vec2 } from './geometry.ts';

/** Precision for positions and sizes in points: under three hundredths of a pixel at any scale. */
export const POINTS = 0.01;

/**
 * How a spring moves, in the SwiftUI convention.
 *
 * `response` is the period of the undamped spring in seconds: smaller is
 * faster. `damping` is the damping ratio: 1 arrives without overshoot, lower
 * values bounce.
 */
export interface Tuning {
  /** Period of the undamped spring, in seconds. */
  readonly response: number;
  /** Damping ratio. 1 is critically damped. */
  readonly damping: number;
}

/** Creates a {@link Tuning} from a response in seconds and a damping ratio. */
export function tuning(response: number, damping: number): Tuning {
  return Object.freeze({ response, damping });
}

export const Tuning = {
  /** Fast and without overshoot. For color and opacity. */
  SNAP: tuning(0.22, 1),
  /** The default for position and size. */
  SMOOTH: tuning(0.38, 0.86),
  /** Lifts, presses and stretches. */
  PRESS: tuning(0.36, 0.62),
  /** A clear wobble, for menus and drops. */
  BOUNCY: tuning(0.48, 0.68),
};

/**
 * A value that follows its target like a damped spring.
 *
 * ```ts
 * const width = new Spring(100);
 * // Called once per frame with the frame time.
 * const moving = width.step(240, Tuning.SMOOTH, 1 / 60);
 * ```
 */
export class Spring {
  /**
   * How close {@link Spring.step} comes to the target before it stops: half
   * a step of an 8 bit color for values from 0 to 1, such as opacity, and a
   * few thousandths of a pixel for positions in points.
   */
  static readonly PRECISION = 0.002;

  /** Current value. */
  value: number;
  /** Current velocity, in units per second. */
  velocity = 0;
  private started: boolean;

  /**
   * Creates a spring resting at `value`. Without one, the first step jumps
   * straight to the target, so a widget never animates in from zero by
   * accident.
   */
  constructor(value?: number) {
    this.value = value ?? 0;
    this.started = value !== undefined;
  }

  /**
   * Moves towards `target` by `dt` seconds and returns `true` while still
   * moving.
   *
   * The step uses the exact solution of the damped oscillator, so the result
   * is the same at any frame rate and a long frame cannot make it unstable.
   * The spring stops once the rest of its motion stays within
   * {@link Spring.PRECISION} of the target.
   */
  step(target: number, t: Tuning, dt: number): boolean {
    return this.stepWithin(target, t, dt, Spring.PRECISION);
  }

  /**
   * Like {@link Spring.step}, but stops once the rest of the motion stays
   * within `precision` of the target, in the units of the value. Use it for
   * values whose units are large, such as a speed in points per second, so
   * the window goes idle as soon as nothing visible moves.
   */
  stepWithin(target: number, t: Tuning, dt: number, precision: number): boolean {
    if (!this.started) {
      this.set(target);
      return false;
    }
    const w = (2 * Math.PI) / Math.max(t.response, 0.01);
    const z = Math.min(Math.max(t.damping, 0.05), 1);
    const x0 = this.value - target;
    const v0 = this.velocity;
    let x: number;
    let v: number;
    let reach: number;
    if (z > 0.999) {
      const c = v0 + w * x0;
      const e = Math.exp(-w * dt);
      x = (x0 + c * dt) * e;
      v = (v0 - w * c * dt) * e;
      // From here x(t) = (x + c t) e^(-w t), and t e^(-w t) peaks at 1 / (e w).
      reach = Math.abs(x) + Math.abs(v + w * x) / (Math.E * w);
    } else {
      const wd = w * Math.sqrt(1 - z * z);
      const e = Math.exp(-z * w * dt);
      const s = Math.sin(wd * dt);
      const c = Math.cos(wd * dt);
      const b = (v0 + z * w * x0) / wd;
      x = e * (x0 * c + b * s);
      v = e * (v0 * c - (z * w * b + wd * x0) * s);
      // The envelope of the oscillation from here on.
      reach = Math.hypot(x, (v + z * w * x) / wd);
    }
    this.value = target + x;
    this.velocity = v;
    if (reach < precision) {
      this.value = target;
      this.velocity = 0;
      return false;
    }
    return true;
  }

  /** Jumps to `value` and stops. */
  set(value: number) {
    this.value = value;
    this.velocity = 0;
    this.started = true;
  }
}

/** Two springs, one per axis. */
export class Spring2d {
  /** Spring of the x axis. */
  readonly x: Spring;
  /** Spring of the y axis. */
  readonly y: Spring;

  /** Creates a spring resting at `value`, or one whose first step jumps to its target. */
  constructor(value?: Vec2) {
    this.x = new Spring(value?.x);
    this.y = new Spring(value?.y);
  }
  /** Current value. */
  value(): Vec2 {
    return vec2(this.x.value, this.y.value);
  }
  /** Current velocity, in units per second. */
  velocity(): Vec2 {
    return vec2(this.x.velocity, this.y.velocity);
  }
  /** Moves towards `target` and returns `true` while still moving. See {@link Spring.step}. */
  step(target: Vec2, t: Tuning, dt: number): boolean {
    // Both axes step before the OR, so one that settles first does not stop the other.
    const x = this.x.step(target.x, t, dt);
    return this.y.step(target.y, t, dt) || x;
  }
  /** Like {@link Spring2d.step}, with a precision. See {@link Spring.stepWithin}. */
  stepWithin(target: Vec2, t: Tuning, dt: number, precision: number): boolean {
    const x = this.x.stepWithin(target.x, t, dt, precision);
    return this.y.stepWithin(target.y, t, dt, precision) || x;
  }
  /** Jumps to `value` and stops. */
  set(value: Vec2) {
    this.x.set(value.x);
    this.y.set(value.y);
  }
}

/**
 * A rectangle whose center and size move on separate springs. Surfaces that
 * change shape use it, which gives them their liquid look.
 */
export class SpringRect {
  /** Spring of the center. */
  readonly center: Spring2d;
  /** Spring of the size. */
  readonly size: Spring2d;

  /** Creates a spring resting at `rect`, or one whose first step jumps to its target. */
  constructor(rect?: Rect) {
    this.center = new Spring2d(rect?.center());
    this.size = new Spring2d(rect?.size());
  }
  /** Moves towards `target` and returns `true` while still moving. */
  step(target: Rect, center: Tuning, size: Tuning, dt: number): boolean {
    const moved = this.center.step(target.center(), center, dt);
    return this.size.step(target.size(), size, dt) || moved;
  }
  /** Like {@link SpringRect.step}, with a precision in points. See {@link Spring.stepWithin}. */
  stepWithin(target: Rect, center: Tuning, size: Tuning, dt: number, precision: number): boolean {
    const moved = this.center.stepWithin(target.center(), center, dt, precision);
    return this.size.stepWithin(target.size(), size, dt, precision) || moved;
  }
  /** Current rectangle. */
  rect(): Rect {
    return Rect.fromCenterSize(this.center.value(), this.size.value().max(Vec2.splat(1)));
  }
}

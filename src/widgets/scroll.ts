/**
 * A scroll area, ported from rust-glass's ScrollArea, with touch scrolling added in the
 * way iOS scrolls: the content follows the finger, keeps gliding after a flick and slows down,
 * and past either end it stretches with resistance and springs back.
 *
 * rust-glass leaves momentum to the system's trackpad events. Browsers send those as wheel
 * events too, with their own glide, so wheel input is only smoothed here; a finger or pen drag
 * gets the glide from this class.
 */
import { Spring, Tuning, tuning } from '../animation.ts';
import { rubberBand } from './thumb.ts';

/** How the content moves in one frame. */
export interface ScrollFrame {
  /** How far the content is scrolled, in points, past the ends while it stretches. */
  readonly offset: number;
  /** How far it can scroll. */
  readonly max: number;
  /** The scroll bar's opacity, from 0 to 1. */
  readonly bar: number;
  /** How far the bar has widened under the pointer, from 0 to 1. */
  readonly wide: number;
  /** `true` while anything moves, so another frame should follow. */
  readonly moving: boolean;
}

/** Points between the scroll bar and the area's right edge. */
export const BAR_INSET = 4;
/** Width of the scroll bar, wider while the pointer is on it. */
export const BAR_WIDTH = 4;

/**
 * Room above and below the scroll bar's track. In a rounded corner it starts where the curve has
 * moved in past the bar, plus a margin, so the bar never pokes out of it.
 */
export function barEnds(corner: number): number {
  const r = Math.max(corner, 0);
  const x = r - BAR_INSET - BAR_WIDTH;
  // Continuous corners curve in further than circles, by up to about a fifth of the radius.
  const curve = x > 0 ? r - Math.sqrt(r * r - x * x) : r;
  return Math.max(6, curve * 1.2 + 6);
}

/** Seconds the bar stays after the content stops, before it fades. */
export const BAR_REST = 0.9;
// iOS's normal deceleration rate, 0.998 per millisecond, as an exponential rate per second.
const GLIDE = -Math.log(0.998) * 1000;
// Past an end the glide dies at this rate and the stretch returns at RETURN.
const OVER_GLIDE = 14;
const RETURN = 9;
const SETTLE = tuning(0.17, 1);
const WHEEL_MOTION = tuning(0.24, 1);
// Velocity from the finger's last stretch of movement, so the flick, not the whole drag, counts.
const SAMPLE_WINDOW = 0.1;

export interface ScrollOptions {
  /** Defaults to vertical. Horizontal scrolling also accepts Shift+wheel. */
  axis?: 'vertical' | 'horizontal' | 'both';
  /** Minimum width of the scrollable layout, excluding padding. Useful for wide tables. */
  contentWidth?: number;
  /** Height of the area in points. Without one it fills the rest of its column. */
  height?: number;
  /** Width of the fade at each scrollable edge, in points. */
  fade?: number;
  /** Room between the area's edges and its content, in points: `x` on the sides, `y` at the top and bottom. */
  padding?: { x: number; y: number };
  /** Corner radius of what the area sits in, so the scroll bar stays clear of a rounded corner. */
  corner?: number;
}

/** Motion, bounds and scrollbar state along one axis. */
export class ScrollAxis {
  /** @internal Where on the scroll bar the pointer holds it. */
  barGrab = 0;

  private readonly spring = new Spring(0);
  private motion = SETTLE;
  // Where the content is headed, before the stretch at the ends is applied.
  private target = 0;
  private content = 0;
  private view = 0;
  private velocity = 0;
  private dragging = false;
  private grabOffset = 0;
  private grabY = 0;
  private samples: { t: number; y: number }[] = [];
  private readonly barSpring = new Spring(0);
  private readonly wideSpring = new Spring(0);
  private lastMove = -Infinity;

  /** How far the content is scrolled, in points. */
  get offset(): number {
    return this.spring.value;
  }
  /** How far the content can scroll, in points. */
  max(): number {
    return Math.max(this.content - this.view, 0);
  }
  /** Whether a finger or the bar is dragging the content. */
  isDragging(): boolean {
    return this.dragging;
  }

  /** Records the viewport and content lengths, as laid out this frame. */
  measure(view: number, content: number): boolean {
    const changed = Math.abs(content - this.content) > 0.5 || Math.abs(view - this.view) > 0.5;
    this.view = view;
    this.content = content;
    return changed;
  }

  /** Scrolls by `delta` points from a wheel or trackpad, positive towards the end. */
  wheel(delta: number, now: number) {
    if (delta === 0) return;
    // From where the content is now, so a wheel during a glide takes over from it smoothly.
    if (this.velocity !== 0) this.target = this.spring.value;
    // On reversal, leftover speed can carry the spring past the new destination.
    if (delta * this.spring.velocity < 0) this.spring.velocity = 0;
    this.velocity = 0;
    this.target += delta;
    this.motion = WHEEL_MOTION;
    this.lastMove = now;
  }

  /** A finger went down at coordinate `y`: the content stops and follows it. */
  press(y: number, now: number) {
    this.dragging = true;
    this.motion = SETTLE;
    this.velocity = 0;
    this.grabOffset = this.unstretch(this.spring.value);
    this.target = this.grabOffset;
    this.grabY = y;
    this.samples = [{ t: now, y }];
    this.lastMove = now;
  }
  /** The finger moved along this axis. */
  drag(y: number, now: number) {
    if (!this.dragging) return;
    this.target = this.grabOffset + (this.grabY - y);
    this.samples.push({ t: now, y });
    while (this.samples.length > 2 && now - this.samples[0]!.t > SAMPLE_WINDOW) this.samples.shift();
    this.lastMove = now;
  }
  /** The finger lifted: the content glides on with the speed it had. */
  release(now: number) {
    if (!this.dragging) return;
    this.dragging = false;
    const first = this.samples[0]!;
    const last = this.samples[this.samples.length - 1]!;
    const span = last.t - first.t;
    // A finger that came to rest before lifting does not fling.
    const still = now - last.t > 0.06;
    this.velocity = span > 0.005 && !still ? Math.max(Math.min((first.y - last.y) / span, 8000), -8000) : 0;
    this.samples = [];
  }

  /** A cancelled gesture must not start a fling. */
  cancel() {
    this.dragging = false;
    this.samples = [];
    this.velocity = 0;
  }

  /** Moves the content to `offset` at once, as dragging the scroll bar does. */
  jump(offset: number, now: number) {
    this.motion = SETTLE;
    this.velocity = 0;
    this.target = Math.min(Math.max(offset, 0), this.max());
    this.spring.set(this.target);
    this.lastMove = now;
  }
  /** Scrolls just far enough that the span from `top` to `bottom`, in content points, shows. */
  reveal(top: number, bottom: number, margin: number, now: number) {
    const start = this.target + margin;
    const end = this.target + this.view - margin;
    const shift = top < start ? top - start : bottom > end ? Math.min(bottom - end, top - start) : 0;
    if (shift === 0) return;
    this.spring.velocity = 0;
    this.motion = SETTLE;
    this.velocity = 0;
    this.target = Math.min(Math.max(this.target + shift, 0), this.max());
    this.lastMove = now;
  }

  /** Advances by `dt` seconds. Hovering or holding the bar keeps it shown. */
  frame(dt: number, now: number, reduceMotion: boolean, barEngaged: boolean): ScrollFrame {
    const max = this.max();
    const limit = reduceMotion ? 0.5 : 46;
    let moving = false;
    if (!this.dragging) {
      if (reduceMotion) {
        this.velocity = 0;
        this.target = Math.min(Math.max(this.target, 0), max);
      }
      if (this.velocity !== 0) {
        this.target += this.velocity * dt;
        const outside = this.target < 0 || this.target > max;
        this.velocity *= Math.exp(-dt * (outside ? OVER_GLIDE : GLIDE));
        if (Math.abs(this.velocity) < 4) this.velocity = 0;
        this.lastMove = now;
        moving = true;
      }
      const inside = Math.min(Math.max(this.target, 0), max);
      if (this.target !== inside) {
        const back = (this.target - inside) * Math.exp(-dt * RETURN);
        this.target = inside + (Math.abs(back) < 0.2 ? 0 : back);
        moving = true;
      }
    }
    const goal = this.stretch(this.target, max, limit);
    if (reduceMotion || this.dragging || this.velocity !== 0) this.spring.set(goal);
    else if (this.spring.stepWithin(goal, this.motion, dt, 0.01)) {
      this.lastMove = now;
      moving = true;
    }
    const shown = barEngaged || now - this.lastMove < BAR_REST;
    if (this.barSpring.step(shown ? 1 : 0, tuning(0.3, 1), dt)) moving = true;
    if (this.wideSpring.step(barEngaged ? 1 : 0, Tuning.SNAP, dt)) moving = true;
    return { offset: this.spring.value, max, bar: this.barSpring.value, wide: this.wideSpring.value, moving: moving || this.dragging };
  }

  /** The offset shown for `target`: past the ends only part of the pull shows, as on iOS. */
  private stretch(target: number, max: number, limit: number): number {
    const inside = Math.min(Math.max(target, 0), max);
    return inside + rubberBand(target - inside, limit);
  }
  // A finger that grabs content while it stretches holds it where it shows.
  private unstretch(shown: number): number {
    const max = this.max();
    const inside = Math.min(Math.max(shown, 0), max);
    const over = shown - inside;
    if (over === 0) return shown;
    // rubberBand(d, L) = sign(d)·(1 − 1/(0.55|d|/L + 1))·L, solved for d.
    const limit = 46;
    const f = Math.min(Math.abs(over) / limit, 0.95);
    return inside + Math.sign(over) * ((1 / (1 - f) - 1) * limit) / 0.55;
  }
}

/** Existing offset, max() and jump() refer to vertical movement. Use `area.x` for horizontal movement. */
export class ScrollArea extends ScrollAxis {
  readonly axis: NonNullable<ScrollOptions['axis']>;
  contentWidth: number;
  height: number | undefined;
  fade: number;
  padding: { readonly x: number; readonly y: number };
  corner: number;
  private horizontal?: ScrollAxis;

  get x(): ScrollAxis {
    return this.horizontal ??= new ScrollAxis();
  }

  constructor(options: ScrollOptions = {}) {
    super();
    this.axis = options.axis ?? 'vertical';
    this.contentWidth = options.contentWidth ?? 0;
    this.height = options.height;
    this.fade = options.fade ?? 0;
    this.padding = options.padding ?? { x: 0, y: 0 };
    this.corner = options.corner ?? 0;
  }
}

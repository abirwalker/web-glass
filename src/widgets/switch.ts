/**
 * Switch, ported from rust-glass's widgets/toggle.rs. Its knob is the droplet thumb: a press
 * lifts it in place, a click flips it, a drag carries it and decides by where it is let go.
 *
 * Driven like {@link Slider}: pass it pointer and key input, call {@link Switch.frame} once per
 * frame with the rectangle of its track, and draw what it returns.
 */
import { tuning } from '../animation.ts';
import { Color } from '../color.ts';
import { Rect, vec2 } from '../geometry.ts';
import type { Glass } from '../material.ts';
import type { Surface, Theme } from '../theme.ts';
import { rubberBand, Thumb, thumbGlass, thumbRect } from './thumb.ts';

export interface SwitchOptions {
  /** Color when on. The default is green. */
  tint?: Color;
  /** Scales the switch. */
  scale?: number;
}

/** What to draw for a switch this frame. */
export interface SwitchFrame {
  /** The track is a capsule: first in {@link SwitchFrame.offColor}, then {@link SwitchFrame.onColor} over it. */
  readonly track: Rect;
  readonly offColor: Color;
  /** The on color, faded in by how far the knob has travelled. */
  readonly onColor: Color;
  readonly thumb: Rect;
  readonly glass: Glass;
  /** Still animating: draw another frame. */
  readonly moving: boolean;
}

export class Switch {
  on: boolean;
  readonly tint: Color;
  readonly scale: number;
  private readonly thumb = new Thumb();
  private held = false;
  private pressed = false;
  private released = false;
  private pointer = 0;
  private origin = 0;
  private grab: number | null = null;
  private flips = 0;

  constructor(on: boolean, options: SwitchOptions = {}) {
    this.on = on;
    this.tint = options.tint ?? Color.GREEN;
    this.scale = options.scale ?? 1;
  }

  /** Size of the track, in points. */
  static size(scale = 1) {
    return vec2(60, 27).mul(scale);
  }

  /** The pointer went down at `x`, in points. Hit testing is up to the caller. */
  press(x: number) {
    this.held = true;
    this.pressed = true;
    this.pointer = x;
    this.origin = x;
  }
  /** The held pointer moved to `x`. */
  drag(x: number) {
    this.pointer = x;
  }
  /** The pointer went up at `x`. */
  release(x: number) {
    if (!this.held) return;
    this.pointer = x;
    this.held = false;
    this.released = true;
  }
  cancel() {
    this.held = this.pressed = this.released = false;
    this.grab = null;
  }

  /** Whether the pointer holds the switch. */
  isHeld(): boolean {
    return this.held;
  }
  /** Flips the switch, as Space and Enter do. */
  toggle() {
    this.flips++;
  }

  /** Applies the input since the last frame and returns what to draw. `track` is the switch's track. */
  frame(track: Rect, theme: Theme, surface: Surface, dt: number, ppp: number): SwitchFrame {
    const k = this.scale;
    const rest = vec2(36, 23).mul(k);
    const lifted = vec2(52, 35).mul(k);
    const t0 = track.snap(ppp);
    const pad = 2 * k;
    const ox = t0.min.x;
    const x0 = pad + rest.x * 0.5;
    const x1 = t0.width() - pad - rest.x * 0.5;
    const mid = (x0 + x1) * 0.5;
    const limit = 5 * k;
    const before = this.on;

    // Grabbing the knob keeps the offset to the pointer; a press beside it carries its center.
    let dragged: number | null = null;
    if (this.held) {
      if (this.pressed) {
        const off = this.pointer - ox - this.thumb.pos.value;
        this.grab = Math.abs(off) < limit * 2.5 ? off : 0;
      }
      if (this.grab !== null) {
        const x = this.pointer - ox - this.grab;
        const inside = Math.min(Math.max(x, x0), x1);
        dragged = inside + rubberBand(x - inside, limit);
      }
    } else {
      this.grab = null;
    }
    const travelled = Math.abs(this.pointer - this.origin);
    if (this.released) {
      this.on = travelled > 4 ? this.thumb.pos.value > mid : !before;
    }
    if (this.flips % 2 === 1) this.on = !this.on;
    this.flips = 0;
    this.pressed = false;
    this.released = false;
    const changed = before !== this.on;

    const home = this.on ? x1 : x0;
    // Without a drag a press only lifts the knob where it is.
    const moved = travelled > 3;
    const target = dragged !== null && moved ? dragged : home;
    // A change crosses lifted, so the knob passes through the lens on its way across.
    if (changed && this.thumb.lift.value < 0.3) this.thumb.lift.value = 0.31;
    const follow = dragged !== null && moved ? tuning(0.14, 0.9) : tuning(0.32, 0.8);
    const f = this.thumb.step(theme, dt, target, follow, this.held, rest, lifted);

    const t = Math.min(Math.max((this.thumb.pos.value - x0) / (x1 - x0), 0), 1);
    const thumb = thumbRect(vec2(ox + this.thumb.pos.value, t0.center().y), f, ppp);
    return {
      track: t0,
      offColor: surface.strongFillColor(),
      onColor: this.tint.fade(t),
      thumb,
      glass: thumbGlass(theme, thumb, f, surface.thumbColor(), k),
      moving: f.moving,
    };
  }
}

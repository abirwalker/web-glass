/**
 * Slider with a droplet thumb, ported from rust-glass's widgets/slider.rs. While held the thumb
 * is a clear lens, so the end of the filled track stays visible under the finger.
 *
 * web-glass has no layout or input layer yet, so the slider is driven directly: pass it pointer
 * and key input, then call {@link Slider.frame} once per frame with its rectangle and draw what
 * it returns. The track, fill and ticks go under the glass, the thumb is the glass.
 */
import { tuning } from '../animation.ts';
import { Color } from '../color.ts';
import { Rect, smoothstep, vec2 } from '../geometry.ts';
import type { Glass } from '../material.ts';
import type { Surface, Theme } from '../theme.ts';
import { rubberBand, Thumb, thumbGlass, thumbRect } from './thumb.ts';

export interface SliderOptions {
  min?: number;
  max?: number;
  /** Snap to multiples of this. */
  step?: number;
  /** How a screen reader reads a value. The default reads a smooth slider from 0 to 1 as a percentage. */
  text?: (value: number) => string;
  /** Enlarges track and thumb. */
  scale?: number;
  /** Color of the filled part. The default is the theme's accent. */
  tint?: Color;
  /** Color of the thumb at rest. The default comes from the surface. */
  knob?: Color;
  /** Color of the empty part of the track. The default comes from the surface. */
  track?: Color;
}

/** What to draw for a slider this frame. */
export interface SliderFrame {
  /** The track, fill and ticks are capsules. */
  readonly track: Rect;
  readonly trackColor: Color;
  readonly fill: Rect;
  readonly fillColor: Color;
  /** Dots marking the steps, for sliders of 1 to 12 steps. */
  readonly ticks: readonly Rect[];
  readonly tickColor: Color;
  readonly thumb: Rect;
  readonly glass: Glass;
  /** Still animating: draw another frame. */
  readonly moving: boolean;
}

export class Slider {
  value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number | null;
  readonly text: ((value: number) => string) | null;
  readonly scale: number;
  readonly tint: Color | null;
  readonly knob: Color | null;
  readonly trackColor: Color | null;
  private readonly thumb = new Thumb();
  private held = false;
  private pressed = false;
  private pointer = 0;
  private grab = 0;
  private nudges = 0;

  constructor(value: number, options: SliderOptions = {}) {
    this.min = options.min ?? 0;
    this.max = options.max ?? 1;
    this.step = options.step ?? null;
    this.text = options.text ?? null;
    this.scale = options.scale ?? 1;
    this.tint = options.tint ?? null;
    this.knob = options.knob ?? null;
    this.trackColor = options.track ?? null;
    this.value = Math.min(Math.max(value, this.min), this.max);
  }

  /** Height the slider needs, in points. */
  static height(theme: Theme, scale = 1): number {
    return Math.max(24 * scale + 8 * scale, Math.min(theme.controlHeight, 32));
  }

  /** The pointer went down at `x`, in points. Hit testing is up to the caller. */
  press(x: number) {
    this.held = true;
    this.pressed = true;
    this.pointer = x;
  }
  /** The held pointer moved to `x`. */
  drag(x: number) {
    this.pointer = x;
  }
  release() {
    this.held = false;
  }
  /** Whether the pointer holds the slider. */
  isHeld(): boolean {
    return this.held;
  }
  /** Moves one step up (`1`) or down (`-1`), as the arrow keys do. Without steps one step is a fortieth of the range. */
  nudge(direction: 1 | -1) {
    this.nudges += direction;
  }

  /** Applies the input since the last frame and returns what to draw. `rect` is the slider's box. */
  frame(rect: Rect, theme: Theme, surface: Surface, dt: number, ppp: number): SliderFrame {
    const k = this.scale;
    const rest = vec2(37, 24).mul(k);
    const lifted = vec2(50.4, 34.6).mul(k);
    const trackH = 7.2 * k;
    const lo = this.min;
    const hi = this.max;
    const span = Math.max(hi - lo, 1e-6);
    // The thumb travels inside the track. All x values are relative to it.
    const ox = rect.min.x;
    const x0 = rest.x * 0.5;
    const x1 = rect.width() - rest.x * 0.5;
    const toX = (v: number) => x0 + (x1 - x0) * Math.min(Math.max((v - lo) / span, 0), 1);

    let over = 0;
    // A track click can start and finish between frames without ever lifting the thumb.
    if (this.held || this.pressed) {
      // Grabbing the thumb keeps the offset to the pointer.
      if (this.pressed) {
        const at = this.thumb.pos.value + ox;
        this.grab = Math.abs(this.pointer - at) < lifted.x * 0.6 ? this.pointer - at : 0;
      }
      const x = this.pointer - ox - this.grab;
      over = rubberBand(x - Math.min(Math.max(x, x0), x1), 10 * k);
      this.value = this.snapped(lo + span * Math.min(Math.max((x - x0) / Math.max(x1 - x0, 1), 0), 1));
    }
    this.pressed = false;
    if (this.nudges !== 0) {
      const s = this.step ?? span / 40;
      this.value = Math.min(Math.max(this.value + this.nudges * s, lo), hi);
      this.nudges = 0;
    }

    const target = toX(this.value) + over;
    // Tight under the finger, loose while catching up after a press elsewhere.
    const gap = Math.abs(this.thumb.pos.value - target) / lifted.x;
    const follow = this.held && this.step === null ? tuning(0.085 + 0.16 * smoothstep(0.4, 1.6, gap), 0.92) : tuning(0.3, 0.82);
    const f = this.thumb.step(theme, dt, target, follow, this.held, rest, lifted);
    const px = ox + this.thumb.pos.value;
    const cy = rect.center().y;

    const track = Rect.fromCenterSize(rect.center(), vec2(rect.width(), trackH));
    const fill = new Rect(track.min, vec2(Math.max(px, track.min.x + trackH), track.max.y));
    const ticks: Rect[] = [];
    if (this.step !== null) {
      const n = Math.round(span / this.step);
      if (n >= 1 && n <= 12) {
        for (let i = 0; i <= n; i++) ticks.push(Rect.fromCenterSize(vec2(ox + toX(lo + this.step * i), cy), vec2(2, 2).mul(k)));
      }
    }
    const thumb = thumbRect(vec2(px, cy), f, ppp);
    return {
      track,
      trackColor: this.trackColor ?? surface.strongFillColor(),
      fill,
      fillColor: this.tint ?? theme.accent,
      ticks,
      tickColor: Color.black(0.16),
      thumb,
      glass: thumbGlass(theme, thumb, f, this.knob ?? surface.thumbColor(), k),
      moving: f.moving,
    };
  }

  private snapped(v: number): number {
    if (this.step === null) return v;
    return Math.min(Math.max(this.min + Math.round((v - this.min) / this.step) * this.step, this.min), this.max);
  }
}

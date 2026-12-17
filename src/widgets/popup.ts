/**
 * Popups, ported from rust-glass's widgets/popup.rs: a glass bubble that grows out of the
 * control that opened it, and flows back into it when it closes. {@link Ui.popup} draws it.
 */
import { POINTS, Spring, SpringRect, tuning } from '../animation.ts';
import { lerp, Rect, smoothstep, vec2, Vec2 } from '../geometry.ts';
import { newKey } from '../adapt.ts';
import { Material } from '../material.ts';
import type { Theme } from '../theme.ts';
import { motionTuning } from './thumb.ts';

/** Blur radius of the content of a popup that has just started to form. */
export const BLUR_WHILE_FORMING = 10;

/**
 * How present the glass of a popup is at progress `t`. The control that opened it fades its own
 * glass the other way, so the two cross over instead of the bubble lingering on top of it.
 */
export function popupPresence(t: number): number {
  return smoothstep(0, 0.4, t);
}

/** How a popup looks this frame, from {@link Popup.frame}. */
export interface PopupFrame {
  /** The bubble. */
  readonly shape: Rect;
  readonly radius: number;
  readonly material: Material;
  /** Opacity of the bubble's glass. */
  readonly presence: number;
  /** Where the content goes: laid out at full size and carried along with the bubble. */
  readonly content: Rect;
  /** Opacity of the content, which comes in once the bubble has mostly formed. */
  readonly show: number;
  /** Blur over the content while the bubble forms. */
  readonly blur: number;
  readonly moving: boolean;
}

export class Popup {
  /** Whether it is open. Set it, or call {@link Popup.toggle}; it closes itself on a click outside or Escape. */
  open = false;
  /** Width of the bubble. It is at least as wide as what opened it. */
  width: number;
  /** @internal Key of the bubble for backdrop adaptation. */
  readonly key = newKey();
  private shape = new SpringRect();
  private t = new Spring(0);
  private height = 0;
  private live = false;
  private anchorAt = Vec2.ZERO;
  private age = 0;

  constructor(width = 230) {
    this.width = width;
  }

  toggle() {
    this.open = !this.open;
  }

  /** Resets animation state so reopening at a new anchor forms fresh from that spot. */
  reset() {
    this.live = false;
    this.age = 0;
  }

  /** How far it has formed, from 0 to 1. The control that opened it fades out with it. */
  progress(): number {
    return this.live ? Math.min(Math.max(this.t.value, 0), 1) : 0;
  }

  /** Whether it opened before this frame, so the click that opened it does not close it. */
  settled(): boolean {
    return this.open && this.age > 1;
  }

  /** Steps the bubble towards `anchor` or its full size inside `screen`. `null` once it is closed and gone. */
  frame(anchor: Rect, screen: Rect, theme: Theme, dt: number): PopupFrame | null {
    const open = this.open;
    if (!open && !this.live) return null;
    if (open && !this.live) {
      this.shape = new SpringRect(anchor);
      this.t = new Spring(0);
      this.live = true;
      this.anchorAt = anchor.min;
      this.age = 0;
    }
    this.age++;
    // Stays glued to an anchor that scrolls or moves with its window.
    const carried = anchor.min.sub(this.anchorAt);
    this.anchorAt = anchor.min;
    this.shape.center.x.value += carried.x;
    this.shape.center.y.value += carried.y;

    const size = vec2(Math.max(this.width, anchor.width()), this.height || 60);
    const full = place(anchor, size, screen);
    const [centerT, sizeT, fadeT] = open
      ? [tuning(0.36, 0.8), tuning(0.4, 0.72), tuning(0.3, 1)]
      : [tuning(0.3, 0.95), tuning(0.3, 0.95), tuning(0.24, 1)];
    let moving = this.shape.stepWithin(open ? full : anchor, motionTuning(theme, centerT), motionTuning(theme, sizeT), dt, POINTS);
    moving = this.t.step(open ? 1 : 0, motionTuning(theme, fadeT), dt) || moving;
    // Gone once it has faded out, even if its shape is still a fraction of a point from the anchor.
    if (!open && (!moving || this.t.value < 0.01)) {
      this.live = false;
      return null;
    }
    const t = Math.min(Math.max(this.t.value, 0), 1);
    const shape = this.shape.rect();
    return {
      shape,
      radius: Math.min(lerp(anchor.height() * 0.5, 22, t), shape.height() * 0.5),
      material: Material.lerp(theme.regular, theme.thick, t),
      presence: popupPresence(t),
      content: full.translate(shape.center().sub(full.center()).mul(0.6)),
      show: smoothstep(0.3, 0.85, t),
      blur: BLUR_WHILE_FORMING * (1 - smoothstep(0.3, 0.95, t)),
      moving,
    };
  }

  /** Takes the height the content needed. Returns `true` when it changed, so the next frame has to follow. */
  measure(height: number): boolean {
    if (Math.abs(height - this.height) <= 0.5) return false;
    this.height = height;
    return true;
  }
}

/** Below the anchor if it fits, otherwise above, always inside the screen. */
export function place(anchor: Rect, size: Vec2, screen: Rect): Rect {
  const below = anchor.max.y + 6 + size.y <= screen.max.y - 8;
  const y = below || anchor.min.y - size.y < 8 ? anchor.min.y : anchor.max.y - size.y;
  const x = anchor.center().x > screen.center().x ? anchor.max.x - size.x : anchor.min.x;
  return Rect.fromMinSize(vec2(x, y), size).clampInside(screen.shrink(8));
}

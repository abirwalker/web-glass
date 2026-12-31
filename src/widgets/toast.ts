/**
 * Toasts: non-modal floating glass notifications on the `toast` layer that stack, pause on hover,
 * auto-dismiss via timed wakes (zero idle frames), and announce politely to screen readers without
 * stealing focus. {@link Ui.toast} draws them.
 */
import { newKey } from '../adapt.ts';
import { POINTS, Spring, tuning } from '../animation.ts';
import type { Color } from '../color.ts';
import { lerp, Rect, smoothstep, vec2, type Vec2 } from '../geometry.ts';
import type { Icon } from '../icon.ts';
import type { TextLayout } from '../gpu/text.ts';
import type { Theme } from '../theme.ts';
import { Button } from './button.ts';
import { motionTuning } from './thumb.ts';

/** Where toasts stack: near the top or bottom edge of the window. */
export type ToastPlacement = 'top' | 'bottom';

export interface ToastOptions {
  /** Where toasts appear in the window. The default is `'top'`. */
  placement?: ToastPlacement;
  /** Default seconds before a toast fades out; `0` stays until dismissed. The default is 3.5. */
  duration?: number;
  /** Maximum open toasts kept at once; older ones dismiss when exceeded. The default is 3. */
  maxVisible?: number;
  /** Vertical gap between stacked toasts, in points. The default is 8. */
  gap?: number;
  /** Distance from the top or bottom edge of the screen, in points. The default is 18. */
  inset?: number;
}

export interface ToastItemOptions {
  /** Optional icon drawn before the message. */
  icon?: Icon;
  /** Color of the icon, such as `Color.GREEN` or `Color.RED`. */
  iconColor?: Color;
  /** Seconds before this toast fades out; `0` stays until dismissed. Overrides the stack default. */
  duration?: number;
  /** Optional action button label inside the pill, such as `'Undo'`. */
  action?: string;
  /** Shows a compact close button. Defaults to `true` when `duration === 0` and no action is given. */
  dismissible?: boolean;
}

/** How one toast looks this frame, from {@link Toast.frame}. */
export interface ToastContent {
  readonly id: number;
  readonly key: number;
  readonly message: string;
  readonly icon: Icon | null;
  readonly iconColor: Color | null;
  readonly action: Button | null;
  readonly closeBtn: Button | null;
  readonly open: boolean;
}

export interface ToastItemFrame extends ToastContent {
  readonly shape: Rect;
  readonly presence: number;
  readonly show: number;
}

/** A line in screen points, ready for a native text host instead of the glyph atlas. */
export interface ToastLine {
  readonly item: ToastItemFrame;
  readonly index: number;
  readonly position: Vec2;
  readonly layout: TextLayout;
  readonly color: Color;
  readonly clip: Rect;
  readonly opacity: number;
}

/** What to draw for the stack this frame, from {@link Toast.frame}. */
export interface ToastFrame {
  readonly items: readonly ToastItemFrame[];
  /** Still animating: draw another frame right away. */
  readonly moving: boolean;
  /** Seconds until the next auto-dismiss, or `Infinity` when none is scheduled. */
  readonly nextWake: number;
}

interface Entry {
  readonly id: number;
  readonly key: number;
  readonly message: string;
  readonly icon: Icon | null;
  readonly iconColor: Color | null;
  readonly action: Button | null;
  readonly closeBtn: Button | null;
  open: boolean;
  size: Vec2;
  remaining: number;
  lastTick: number | null;
  hovered: boolean;
  readonly t: Spring;
  readonly y: Spring;
}

const EDGE_MARGIN = 18;
const SCREEN_MARGIN = 16;

export class Toast {
  placement: ToastPlacement;
  duration: number;
  maxVisible: number;
  gap: number;
  inset: number;
  private nextId = 1;
  private entries: Entry[] = [];

  constructor(options: ToastOptions = {}) {
    this.placement = options.placement ?? 'top';
    this.duration = options.duration ?? 3.5;
    this.maxVisible = Math.max(options.maxVisible ?? 3, 1);
    this.gap = options.gap ?? 8;
    this.inset = options.inset ?? EDGE_MARGIN;
  }

  /** Shows a toast and returns its id, which {@link Ui.toast} returns if its action is clicked. */
  show(message: string, options: ToastItemOptions = {}): number {
    const id = this.nextId++;
    const duration = options.duration ?? this.duration;
    const action = options.action ? new Button(options.action, { kind: 'plain', size: 'small' }) : null;
    const dismissible = options.dismissible ?? (duration <= 0 && !action);
    const closeBtn = dismissible ? new Button('', { icon: 'Close', size: 'small' }) : null;
    this.entries.unshift({
      id,
      key: newKey(),
      message,
      icon: options.icon ?? null,
      iconColor: options.iconColor ?? null,
      action,
      closeBtn,
      open: true,
      size: vec2(220, 44),
      remaining: duration > 0 ? duration : Infinity,
      lastTick: null,
      hovered: false,
      t: new Spring(0),
      y: new Spring(),
    });
    // Dismiss oldest open toasts past maxVisible so the stack stays bounded.
    let openSeen = 0;
    for (const e of this.entries) {
      if (!e.open) continue;
      openSeen++;
      if (openSeen > this.maxVisible) e.open = false;
    }
    return id;
  }

  /** Dismisses toast `id`, or all open toasts when `id` is omitted. */
  dismiss(id?: number) {
    for (const e of this.entries) {
      if (id === undefined || e.id === id) e.open = false;
    }
  }

  /** Number of currently open toasts. */
  count(): number {
    let n = 0;
    for (const e of this.entries) if (e.open) n++;
    return n;
  }

  /** Whether toast `id` is still open (not yet dismissed). */
  has(id: number): boolean {
    return this.entries.some(e => e.id === id && e.open);
  }

  /** @internal Updates whether the pointer is over toast `id`. Returns `true` when hover changed. */
  setHovered(id: number, hovered: boolean): boolean {
    const e = this.entries.find(item => item.id === id);
    if (!e || e.hovered === hovered) return false;
    e.hovered = hovered;
    return true;
  }

  /** @internal Takes the measured pill size of toast `id`. Returns `true` when it changed. */
  measure(id: number, size: Vec2): boolean {
    const e = this.entries.find(item => item.id === id);
    if (!e) return false;
    if (Math.abs(e.size.x - size.x) <= 0.5 && Math.abs(e.size.y - size.y) <= 0.5) return false;
    e.size = size;
    return true;
  }

  /** Steps springs and timers for all live toasts inside `screen`. */
  frame(screen: Rect, theme: Theme, now: number, dt: number, measure?: (item: ToastContent) => Vec2): ToastFrame {
    if (!this.entries.length) return { items: [], moving: false, nextWake: Infinity };

    let moving = false;
    let nextWake = Infinity;
    let cursor = this.placement === 'top' ? screen.min.y + this.inset : screen.max.y - this.inset;
    const kept: Entry[] = [];
    const items: ToastItemFrame[] = [];

    for (const e of this.entries) {
      // The first spring step needs the real wrapped height and width, even after an idle wake.
      if (measure) e.size = measure(e);
      if (e.open && e.remaining < Infinity) {
        // Real clock delta lets a sleeping frame loop dismiss on time without per-frame wakes.
        if (e.lastTick !== null && !e.hovered) e.remaining -= Math.max(now - e.lastTick, 0);
        e.lastTick = now;
        if (e.remaining <= 0) e.open = false;
        else if (!e.hovered) nextWake = Math.min(nextWake, e.remaining);
      } else {
        e.lastTick = now;
      }

      const targetY = this.placement === 'top' ? cursor : cursor - e.size.y;
      if (e.open) {
        cursor = this.placement === 'top' ? cursor + e.size.y + this.gap : cursor - e.size.y - this.gap;
      }

      const fadeT = e.open ? tuning(0.34, 0.84) : tuning(0.24, 1);
      let itemMoving = e.t.step(e.open ? 1 : 0, motionTuning(theme, fadeT), dt);
      itemMoving = e.y.stepWithin(targetY, motionTuning(theme, tuning(0.34, 0.86)), dt, POINTS) || itemMoving;

      if (!e.open && (!itemMoving || e.t.value < 0.01)) continue;
      kept.push(e);
      moving ||= itemMoving;

      const t = Math.min(Math.max(e.t.value, 0), 1);
      const maxW = Math.max(screen.width() - SCREEN_MARGIN * 2, 120);
      const width = Math.min(e.size.x, maxW);
      const rest = Rect.fromMinSize(vec2(screen.center().x - width * 0.5, e.y.value), vec2(width, e.size.y))
        .clampInside(screen.shrink(SCREEN_MARGIN));
      let shape = rest;
      if (!theme.reduceMotion) {
        const shift = (this.placement === 'top' ? -18 : 18) * (1 - t);
        const scale = lerp(0.92, 1, t);
        shape = rest.translate(vec2(0, shift)).scaleFromCenter(scale, scale);
      }

      items.push({
        id: e.id,
        key: e.key,
        message: e.message,
        icon: e.icon,
        iconColor: e.iconColor,
        action: e.action,
        closeBtn: e.closeBtn,
        open: e.open,
        shape,
        presence: smoothstep(0, 0.55, t),
        show: smoothstep(0.1, 0.78, t),
      });
    }

    this.entries = kept;
    return { items, moving, nextWake };
  }
}

/**
 * Modal alerts: a compact glass dialog on the `modal` layer for confirmations and notices, with
 * wrapped title and message text and one or more action buttons. {@link Ui.alert} draws it.
 */
import { newKey } from '../adapt.ts';
import { POINTS, Spring, tuning } from '../animation.ts';
import { Color } from '../color.ts';
import { lerp, Rect, smoothstep, vec2 } from '../geometry.ts';
import type { Icon } from '../icon.ts';
import type { Theme } from '../theme.ts';
import { Button } from './button.ts';
import { ScrollArea } from './scroll.ts';
import { motionTuning } from './thumb.ts';

/** Visual emphasis of an alert action button. */
export type AlertActionKind = 'default' | 'cancel' | 'destructive';

export interface AlertAction {
  readonly label: string;
  readonly kind?: AlertActionKind;
}

export interface AlertOptions {
  /** Short heading of the alert. */
  title: string;
  /** Optional body text explaining the choice; wraps to the alert's width. */
  message?: string;
  /** Optional icon drawn above the title. */
  icon?: Icon;
  /** Buttons shown at the bottom. Defaults to a single `OK` action. */
  actions?: readonly AlertAction[];
  /** Preferred width in points, clamped to fit the screen. The default is 310. */
  width?: number;
  /** Whether Escape triggers the cancel action (or closes a single-action alert). The default is `true`. */
  escapeCancels?: boolean;
}

/** How an alert looks this frame, from {@link Alert.frame}. */
export interface AlertFrame {
  /** The alert card, animated along its spring. */
  readonly shape: Rect;
  /** Continuous corner radius in points. */
  readonly radius: number;
  /** Opacity of the glass, from 0 to 1. */
  readonly presence: number;
  /** Opacity of the scrim behind the alert, from 0 to 1. */
  readonly scrim: number;
  /** Opacity of the content inside the alert, from 0 to 1. */
  readonly show: number;
  /** Still animating: draw another frame. */
  readonly moving: boolean;
}

const ALERT_RADIUS = 28;
const SCREEN_MARGIN = 16;

export class Alert {
  /** Whether it is open. Set it, or call {@link Alert.show} / {@link Alert.close}. */
  open = false;
  title: string;
  message: string;
  icon: Icon | null;
  width: number;
  escapeCancels: boolean;
  readonly actions: readonly AlertAction[];
  /** @internal Retained buttons corresponding to {@link Alert.actions}. */
  readonly buttons: readonly Button[];
  /** @internal Key of the glass for backdrop adaptation. */
  readonly key = newKey();
  /** @internal Scrolls long messages when the alert hits its maximum height. */
  readonly scroller = new ScrollArea({ fade: 10, padding: { x: 0, y: 0 }, corner: 12 });
  /** @internal Control that had focus or was clicked when the alert opened. */
  opener: { id: string; byKey: boolean } | null = null;
  /** @internal Whether the alert was open on the previous frame. */
  wasOpen = false;
  private t = new Spring(0);
  private h = new Spring();
  private measured = 160;
  private live = false;
  private age = 0;

  constructor(options: AlertOptions) {
    this.title = options.title;
    this.message = options.message ?? '';
    this.icon = options.icon ?? null;
    this.width = options.width ?? 310;
    this.escapeCancels = options.escapeCancels ?? true;
    const actions: readonly AlertAction[] = options.actions?.length ? options.actions : [{ label: 'OK', kind: 'default' }];
    this.actions = actions;
    this.buttons = actions.map(a => {
      const kind = a.kind ?? 'default';
      if (kind === 'destructive') return new Button(a.label, { kind: 'tinted', tint: Color.RED });
      if (kind === 'cancel') return new Button(a.label, { kind: 'glass' });
      return new Button(a.label, { kind: 'prominent' });
    });
  }

  show() {
    this.open = true;
  }

  close() {
    this.open = false;
  }

  /** How far it has opened, from 0 to 1. */
  progress(): number {
    return this.live ? Math.min(Math.max(this.t.value, 0), 1) : 0;
  }

  /** Whether it opened before this frame, so the press that opened it does not dismiss it. */
  settled(): boolean {
    return this.open && this.age > 1;
  }

  /** Steps the alert towards open or closed inside `screen`. `null` once it is closed and gone. */
  frame(screen: Rect, theme: Theme, dt: number): AlertFrame | null {
    const open = this.open;
    if (!open && !this.live) return null;
    if (open && !this.live) {
      this.t = new Spring(0);
      this.h = new Spring();
      this.live = true;
      this.age = 0;
    }
    this.age++;

    const maxW = Math.max(screen.width() - SCREEN_MARGIN * 2, 180);
    const maxH = Math.max(screen.height() - SCREEN_MARGIN * 2, 120);
    const width = Math.min(this.width, maxW);
    const targetH = Math.min(Math.max(this.measured, 96), maxH);

    const fadeT = open ? tuning(0.32, 0.84) : tuning(0.22, 1);
    let moving = this.t.step(open ? 1 : 0, motionTuning(theme, fadeT), dt);
    moving = this.h.stepWithin(targetH, motionTuning(theme, tuning(0.28, 0.92)), dt, POINTS) || moving;
    if (!open && (!moving || this.t.value < 0.01)) {
      this.live = false;
      return null;
    }

    const t = Math.min(Math.max(this.t.value, 0), 1);
    const height = Math.min(Math.max(this.h.value, 96), maxH);
    const rest = Rect.fromCenterSize(screen.center(), vec2(width, height)).clampInside(screen.shrink(SCREEN_MARGIN));
    const scale = theme.reduceMotion ? 1 : lerp(0.92, 1, t);
    const shape = scale === 1 ? rest : rest.scaleFromCenter(scale, scale);

    return {
      shape,
      radius: ALERT_RADIUS,
      presence: smoothstep(0, 0.5, t),
      scrim: smoothstep(0, 0.85, t),
      show: smoothstep(0.1, 0.78, t),
      moving,
    };
  }

  /** Takes the total height the alert wants. Returns `true` when it changed enough to follow. */
  measure(height: number): boolean {
    if (Math.abs(height - this.measured) <= 0.5) return false;
    this.measured = height;
    return true;
  }
}

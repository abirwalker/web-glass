import { ScrollArea, type ScrollFrame } from './scroll.ts';
import { newKey } from '../adapt.ts';
import { Spring, Tuning } from '../animation.ts';
import { lerp, rect, type Rect, vec2 } from '../geometry.ts';
import type { Theme } from '../theme.ts';
import { Select, type SelectOptions } from './select.ts';

export interface MorphSelectOptions extends SelectOptions {
  /** Expanded width in points. The menu never shrinks below the trigger width. */
  popupWidth?: number;
}

const spring = Tuning.BOUNCY;
const inset = 6;

/** Shared by the Canvas widget and its native label host. */
export class MorphLayout {
  readonly inset = inset;
  readonly key = newKey();
  private readonly progress = new Spring(0);
  readonly scroll = new ScrollArea();
  bar: { hit: Rect; thumb: Rect } | null = null;
  barEngaged = false;
  private pending: number | undefined;

  reveal(index: number) {
    this.pending = index;
  }

  order: number[] = [];

  height(theme: Theme) {
    return Math.max(44, theme.controlHeight);
  }

  frame(select: MorphSelect, anchor: Rect, screen: Rect, theme: Theme, dt: number, now = 0,
    advance?: (view: Rect) => ScrollFrame) {
    if (!this.order.length || (select.open && !select.wasOpen)) {
      // Keep the outgoing rows in place until the next opening.
      this.order = [select.selected, ...select.options.map((_, i) => i).filter(i => i !== select.selected)];
    }
    const target = select.open ? 1 : 0;
    if (theme.reduceMotion) this.progress.set(target);
    let moving = !theme.reduceMotion && this.progress.step(target, spring, dt);
    // Negative progress is clipped. Stop here so the closed trigger cannot spring open again.
    if (moving && !select.open && this.progress.value <= 0) {
      this.progress.set(0);
      moving = false;
    }
    const stretch = Math.max(0, this.progress.value);
    const t = Math.min(1, stretch);
    const rowHeight = this.height(theme);
    const expanded = Math.max(anchor.width(), select.popupWidth ?? 184);
    const width = Math.min(screen.width(), lerp(anchor.width(), Math.min(expanded, screen.width()), stretch));
    const content = this.order.length * rowHeight;
    const below = screen.max.y - anchor.min.y;
    const anchored = below >= 3 * rowHeight + 2 * inset;
    const available = anchored ? below : screen.height();
    const clearance = Math.max(0, Math.min(rowHeight / 2, (available - rowHeight) * 0.06));
    const openHeight = Math.min(available - clearance, content + 2 * inset);
    const height = Math.min(available, lerp(rowHeight, openHeight, stretch));
    const x = anchor.center().x > screen.center().x ? anchor.max.x-width : anchor.min.x;
    const top = Math.min(anchor.min.y, screen.max.y - openHeight - clearance);
    const shape = rect(x, lerp(anchor.min.y, top, t), width, height).clampInside(screen);
    this.scroll.measure(Math.max(0,openHeight-2*inset), content);
    const overflow = this.scroll.max() > 0;
    const view = overflow ? shape.shrink(inset*t) : shape;
    if ((select.open && !select.wasOpen) || !overflow) {
      this.scroll.cancel();
      this.scroll.jump(0, -Infinity);
    }
    if (this.pending !== undefined && select.open) {
      const top = this.order.indexOf(this.pending) * rowHeight;
      this.scroll.reveal(top, top+rowHeight, 0, now);
    }
    this.pending = undefined;
    const scroll = overflow && select.open
      ? advance?.(view) ?? this.scroll.frame(dt, now, theme.reduceMotion, this.barEngaged)
      : null;
    // A closing list should travel only as far as the visible selection, even after a long scroll.
    const chosen = select.open ? 0 : this.order.indexOf(select.selected);
    const offset = scroll?.offset ?? this.scroll.offset;
    const distance = chosen * rowHeight - offset;
    const offscreen = distance + rowHeight <= 0 || distance >= openHeight - 2 * inset;
    const radius = rowHeight / 2;
    const rows = this.order.map((index, i) => {
      const y = select.open || offscreen ? i * rowHeight - offset : (i - chosen) * rowHeight + distance * t;
      const bounds = rect(shape.min.x+inset, shape.min.y+inset*t+(!select.open && offscreen && i === chosen ? 0 : y), width-2*inset, rowHeight);
      return { index, bounds };
    });
    const center = vec2(shape.max.x-radius-(overflow ? inset*t : 0), rows[chosen]!.bounds.center().y);
    const point = (x: number, y: number) => center.add(vec2(x-12, y-12).mul(18/24));
    const stroke = [point(6-t, 9+3.5*t), point(12-2*t, 15+2.5*t), point(18+1.5*t, 9-2*t)] as const;
    return { shape, view, scroll, rows, offscreen, radius, innerRadius: radius-inset, stroke, moving: moving || !!scroll?.moving,
      reveal: Math.min(1, Math.max(0, (t-.45)/.55)) };
  }
}

/** A selector that expands in place with the current value first. Draw with Ui.morphSelect. */
export class MorphSelect extends Select {
  readonly morph = new MorphLayout();
  popupWidth?: number;

  constructor(options: readonly string[], selected = 0, settings: MorphSelectOptions = {}) {
    super(options, selected, settings);
    this.popupWidth = settings.popupWidth;
  }
}

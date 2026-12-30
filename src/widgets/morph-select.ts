import { newKey } from '../adapt.ts';
import { Spring, tuning } from '../animation.ts';
import { lerp, rect, type Rect, vec2 } from '../geometry.ts';
import type { Theme } from '../theme.ts';
import { Select, type SelectOptions } from './select.ts';

export interface MorphSelectOptions extends SelectOptions {
  /** Expanded width in points. The menu never shrinks below the trigger width. */
  popupWidth?: number;
}

const spring = tuning(0.34, 0.82);
const inset = 6;

/** Shared by the Canvas widget and its native label host. */
export class MorphLayout {
  readonly inset = inset;
  readonly key = newKey();
  private readonly progress = new Spring(0);
  order: number[] = [];

  height(theme: Theme) {
    return Math.max(44, theme.controlHeight);
  }

  frame(select: MorphSelect, anchor: Rect, screen: Rect, theme: Theme, dt: number) {
    if (!this.order.length || (select.open && !select.wasOpen)) {
      // Keep the outgoing rows in place until the next opening.
      this.order = [select.selected, ...select.options.map((_, i) => i).filter(i => i !== select.selected)];
    }
    const target = select.open ? 1 : 0;
    if (theme.reduceMotion) this.progress.set(target);
    const moving = !theme.reduceMotion && this.progress.step(target, spring, dt);
    const t = this.progress.value;
    const rowHeight = this.height(theme);
    const expanded = Math.max(anchor.width(), select.popupWidth ?? 184);
    const width = lerp(anchor.width(), Math.min(expanded, screen.width()), t);
    const height = rowHeight + ((this.order.length-1)*rowHeight + 2*inset)*t;
    const x = anchor.center().x > screen.center().x ? anchor.max.x-width : anchor.min.x;
    const shape = rect(x, anchor.min.y, width, height).clampInside(screen);
    const radius = rowHeight / 2;
    const rows = this.order.map((index, i) => {
      const bounds = rect(shape.min.x+inset, shape.min.y+inset*t+i*rowHeight, width-2*inset, rowHeight);
      return { index, bounds };
    });
    const center = vec2(shape.max.x-radius, rows[0]!.bounds.center().y);
    const point = (x: number, y: number) => center.add(vec2(x-12, y-12).mul(18/24));
    const stroke = [point(6-t, 9+3.5*t), point(12-2*t, 15+2.5*t), point(18+1.5*t, 9-2*t)] as const;
    return { shape, rows, radius, innerRadius: radius-inset, stroke, moving,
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

import { POINTS, Spring, tuning } from '../animation.ts';
import { Rect, vec2 } from '../geometry.ts';
import type { Icon } from '../icon.ts';
import type { Theme } from '../theme.ts';
import { motionTuning } from './thumb.ts';
import { DragGroup, type ReorderMove } from './drag-drop.ts';

export interface NavItem {
  readonly icon: Icon;
  readonly label: string;
}

const ROW = 38;
const PITCH = ROW + 2;

export class NavList {
  private entries: readonly NavItem[];
  /** Show trailing grips for drag and drop and keyboard reordering. */
  reorderable = false;
  /** @internal */
  readonly moves = new DragGroup<NavItem>();
  private index = 0;
  private readonly slide: Spring;

  constructor(items: readonly NavItem[], selected = 0) {
    if (!items.length) throw new RangeError('NavList needs at least one item');
    this.entries = items;
    this.selected = selected;
    this.slide = new Spring(this.index * PITCH);
  }

  get items(): readonly NavItem[] {
    return this.entries;
  }

  /** @internal Keep selection on the same item without modifying the caller's array. */
  move({ from, to }: ReorderMove) {
    const selected = this.items[this.selected]!;
    const next = [...this.items];
    next.splice(to, 0, ...next.splice(from, 1));
    this.entries = next;
    this.selected = next.indexOf(selected);
  }

  get selected() {
    return this.index;
  }

  set selected(value: number) {
    if (Number.isFinite(value)) this.index = Math.max(0, Math.min(this.items.length - 1, Math.round(value)));
  }

  height(): number {
    return (this.items.length - 1) * PITCH + ROW;
  }

  /** @internal */
  row(rect: Rect, index: number): Rect {
    return Rect.fromMinSize(rect.min.add(vec2(0, index * PITCH)), vec2(rect.width(), ROW));
  }

  /** @internal */
  frame(rect: Rect, theme: Theme, dt: number) {
    const moving = this.slide.stepWithin(this.index * PITCH, motionTuning(theme, tuning(0.34, 0.78)), dt, POINTS);
    const stretch = Math.min(Math.abs(this.slide.velocity / PITCH) * 0.9, 9);
    const highlight = this.row(rect, 0).translate(vec2(0, this.slide.value)).expand2(vec2(-0.2 * stretch, 0.35 * stretch));
    return { highlight, moving };
  }
}

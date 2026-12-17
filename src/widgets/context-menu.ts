/**
 * Context menu: a glass menu that forms at the pointer on right-click or touch long-press, or at
 * the focused control on Shift+F10 or the ContextMenu key. {@link Ui.contextMenu} draws it.
 */
import { Vec2 } from '../geometry.ts';
import { Popup } from './popup.ts';

export interface ContextMenuOptions {
  /** Width of the menu in points. Defaults to 220. */
  width?: number;
  /** Accessible name read to screen readers while open. Defaults to `"Context menu"`. */
  label?: string;
}

export class ContextMenu {
  /** Width of the menu in points. */
  width: number;
  /** Accessible name of the menu. */
  label: string;
  /** Retained popup that animates the menu out of the anchor point and keeps it on screen. */
  readonly popup: Popup;
  /** @internal Where the menu was opened, in points. */
  anchor: Vec2 = Vec2.ZERO;
  /** @internal Keyboard-highlighted item index while open, or `-1` when none. */
  highlighted = -1;
  /** @internal Control that had focus before a keyboard open, so closing returns focus to it. */
  opener: string | null = null;
  /** @internal Last pointer position while open, so a stationary cursor does not fight arrow keys. */
  lastPointer: Vec2 | null = null;
  /** @internal Whether the menu was open on the previous frame. */
  wasOpen = false;
  /** @internal Number of items drawn on the previous open frame. */
  itemCount = 0;

  constructor(opts: ContextMenuOptions = {}) {
    this.width = opts.width ?? 220;
    this.label = opts.label ?? 'Context menu';
    this.popup = new Popup(this.width);
  }

  /** Whether the context menu is currently open. */
  get open(): boolean {
    return this.popup.open;
  }
  set open(v: boolean) {
    this.popup.open = v;
  }

  /** Opens the menu at `point` in window points, forming fresh from that spot. */
  openAt(point: Vec2) {
    this.anchor = point;
    this.popup.width = this.width;
    this.popup.reset();
    this.popup.open = true;
  }

  /** Moves the keyboard highlight by `delta`, stopping at the ends. */
  nudgeHighlight(delta: number, count = this.itemCount): boolean {
    if (count <= 0) return false;
    const base = this.highlighted < 0 ? (delta > 0 ? -1 : count) : this.highlighted;
    const next = Math.min(Math.max(base + delta, 0), count - 1);
    if (next === this.highlighted) return false;
    this.highlighted = next;
    return true;
  }
}

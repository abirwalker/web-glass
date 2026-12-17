/**
 * Select (dropdown): a button showing the chosen option that grows into a glass menu of options
 * via {@link Popup} and flows back when an option is picked or dismissed. {@link Ui.select} draws it.
 */
import type { Vec2 } from '../geometry.ts';
import type { Icon } from '../icon.ts';
import { Button } from './button.ts';
import { Popup } from './popup.ts';

export interface SelectOptions {
  /** Width of the button and menu in points. Defaults to the available width (up to 260). */
  width?: number;
  /** Optional icon drawn before the chosen option on the trigger button. */
  icon?: Icon;
}

export class Select {
  readonly options: readonly string[];
  /** Index of the chosen option, clamped to {@link Select.options}. */
  selected: number;
  width: number | null;
  icon: Icon | null;
  /** Retained popup that animates the option menu out of the button. */
  readonly popup: Popup;
  /** @internal Retained button for press physics, surface fills, and backdrop adaptation. */
  readonly button: Button;
  /** @internal Keyboard-highlighted option index while open, or `-1` when closed. */
  highlighted = -1;
  /** @internal Last pointer position while open, so a stationary cursor does not fight arrow keys. */
  lastPointer: Vec2 | null = null;
  /** @internal Whether the menu was open on the previous frame. */
  wasOpen = false;

  constructor(options: readonly string[], selected = 0, opts: SelectOptions = {}) {
    if (!options.length) throw new Error('Select needs at least one option.');
    this.options = options;
    this.selected = clampIndex(selected, options.length);
    this.width = opts.width ?? null;
    this.icon = opts.icon ?? null;
    this.popup = new Popup(opts.width ?? 180);
    this.button = new Button(this.value(), { icon: this.icon ?? undefined });
  }

  /** Label of the currently selected option. */
  value(): string {
    return this.options[clampIndex(this.selected, this.options.length)]!;
  }

  /** Whether the dropdown menu is currently open. */
  get open(): boolean {
    return this.popup.open;
  }
  set open(v: boolean) {
    this.popup.open = v;
  }

  /** Moves the keyboard highlight by `delta`, stopping at the ends. */
  nudgeHighlight(delta: number): boolean {
    const base = this.highlighted < 0 ? clampIndex(this.selected, this.options.length) : this.highlighted;
    const next = clampIndex(base + delta, this.options.length);
    if (next === this.highlighted) return false;
    this.highlighted = next;
    return true;
  }
}

function clampIndex(i: number, length: number): number {
  return Math.min(Math.max(Math.round(i), 0), length - 1);
}

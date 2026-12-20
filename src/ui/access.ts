/**
 * What the controls tell assistive technology. Everything is drawn on a canvas, which a screen
 * reader cannot see into, so each control describes itself every frame and an
 * {@link AccessHost} mirrors the descriptions as elements it can read. On the web, {@link listen}
 * sets one up.
 */
import type { Rect } from '../geometry.ts';

/** What a control is, by its ARIA role. `text` is a label, `img` a picture, `dialog`/`alertdialog` modals, `status` a live announcement. */
export type Role =
  | 'button' | 'link' | 'checkbox' | 'radio' | 'switch' | 'spinbutton' | 'slider' | 'tab' | 'menuitem' | 'menuitemcheckbox'
  | 'textbox' | 'progressbar' | 'meter' | 'text' | 'img' | 'dialog' | 'alertdialog' | 'status' | 'radiogroup' | 'tablist'
  | 'combobox' | 'listbox' | 'option' | 'menu' | 'table' | 'row' | 'columnheader' | 'cell';

export interface AccessInfo {
  readonly role: Role;
  /** What it is called, read out first. */
  readonly label: string;
  /** Whether it is on: a checkbox, radio, switch, selected tab or checked menu item. */
  readonly checked?: boolean;
  /** For a slider or a progress bar. */
  readonly value?: number;
  readonly min?: number;
  readonly max?: number;
  /** Between the values a slider can take; none for a smooth one. */
  readonly step?: number;
  /** How a slider's value reads, such as "3 of 6", when the number alone would not say it. */
  readonly valueText?: string;
  /** For a group: the ids of the controls it holds, which read under its label. */
  readonly owns?: readonly string[];
  /** For a button that opens a menu: whether the menu is open. */
  readonly expanded?: boolean;
  /** For a text box: what it holds, and whether it takes several lines. */
  readonly text?: string;
  readonly multiline?: boolean;
  /** For a dialog: `false` when the page around it stays usable, as beside a floating window. */
  readonly modal?: boolean;
}

/** A control as described this frame, at `rect` in points. */
export interface AccessNode extends AccessInfo {
  readonly id: string;
  readonly rect: Rect;
}

/** Something a screen reader did to a control: activated it, moved focus to it or set its value. */
export type AccessAction = { readonly kind: 'click' | 'focus' } | { readonly kind: 'set'; readonly value: number };

/** Where the descriptions go after each frame. */
export interface AccessHost {
  /**
   * The controls of the frame in reading order, and the one with focus. `byKey` is whether focus
   * came from the keyboard, so the host should move the screen reader there too.
   */
  update(nodes: readonly AccessNode[], focus: string | null, byKey: boolean): void;
}

/**
 * A row of icon buttons on one piece of glass, after rust-glass's ButtonGroup in
 * widgets/button.rs. The whole bar swells around the pressed button. {@link Ui.buttonGroup}
 * draws it.
 */
import { newKey } from '../adapt.ts';
import type { Icon } from '../icon.ts';
import { Press } from './press.ts';

export interface ButtonGroupItem {
  readonly icon: Icon;
  /** Shown as its tooltip. */
  readonly label: string;
}

export class ButtonGroup {
  readonly items: readonly ButtonGroupItem[];
  /** @internal */
  readonly presses: readonly Press[];
  /** @internal Key of the bar for backdrop adaptation. */
  readonly key = newKey();

  constructor(items: readonly ButtonGroupItem[]) {
    this.items = items;
    this.presses = items.map(() => new Press());
  }
}

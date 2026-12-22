/**
 * A row of icon buttons on one piece of glass, after rust-glass's ButtonGroup in
 * widgets/button.rs. The whole bar swells around the pressed button. {@link Ui.buttonGroup}
 * draws it.
 */
import { newKey } from '../adapt.js';
import { Press } from './press.js';
export class ButtonGroup {
    items;
    /** @internal */
    presses;
    /** @internal Key of the bar for backdrop adaptation. */
    key = newKey();
    constructor(items) {
        this.items = items;
        this.presses = items.map(() => new Press());
    }
}

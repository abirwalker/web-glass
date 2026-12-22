import { Button } from './button.js';
import { Popup } from './popup.js';
export class Select {
    options;
    /** Index of the chosen option, clamped to {@link Select.options}. */
    selected;
    width;
    icon;
    /** Retained popup that animates the option menu out of the button. */
    popup;
    /** @internal Retained button for press physics, surface fills, and backdrop adaptation. */
    button;
    /** @internal Keyboard-highlighted option index while open, or `-1` when closed. */
    highlighted = -1;
    /** @internal Last pointer position while open, so a stationary cursor does not fight arrow keys. */
    lastPointer = null;
    /** @internal Whether the menu was open on the previous frame. */
    wasOpen = false;
    constructor(options, selected = 0, opts = {}) {
        if (!options.length)
            throw new Error('Select needs at least one option.');
        this.options = options;
        this.selected = clampIndex(selected, options.length);
        this.width = opts.width ?? null;
        this.icon = opts.icon ?? null;
        this.popup = new Popup(opts.width ?? 180);
        this.button = new Button(this.value(), { icon: this.icon ?? undefined });
    }
    /** Label of the currently selected option. */
    value() {
        return this.options[clampIndex(this.selected, this.options.length)];
    }
    /** Whether the dropdown menu is currently open. */
    get open() {
        return this.popup.open;
    }
    set open(v) {
        this.popup.open = v;
    }
    /** Moves the keyboard highlight by `delta`, stopping at the ends. */
    nudgeHighlight(delta) {
        const base = this.highlighted < 0 ? clampIndex(this.selected, this.options.length) : this.highlighted;
        const next = clampIndex(base + delta, this.options.length);
        if (next === this.highlighted)
            return false;
        this.highlighted = next;
        return true;
    }
}
function clampIndex(i, length) {
    return Math.min(Math.max(Math.round(i), 0), length - 1);
}

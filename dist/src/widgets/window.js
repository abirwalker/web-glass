/**
 * A floating glass window, after rust-glass's widgets/window.rs: drag it by its title bar, fold it
 * to the bar with its chevron or a double click, and close it with the button at its left end.
 * It scales in from a little smaller as it opens, and its shadow deepens while it is held.
 */
import { newKey } from '../adapt.js';
import { Spring, tuning, Tuning } from '../animation.js';
import { vec2, Vec2 } from '../geometry.js';
import { Button } from './button.js';
import { motionTuning } from './thumb.js';
/** Height of a window's title bar, in points. */
export const WINDOW_BAR = 46;
export class FloatingWindow {
    title;
    open;
    folded = false;
    width;
    closable;
    /** @internal */
    key = newKey();
    /** @internal Top left corner. */
    at;
    /** @internal Where in the bar the pointer took hold. */
    grab = Vec2.ZERO;
    /** @internal Height with the content, measured the last time it was laid out. */
    height = 0;
    /** @internal */
    closeButton = new Button('', { icon: 'Close', size: 'small' });
    /** @internal */
    foldButton = new Button('', { icon: 'ChevronUp', size: 'small' });
    presence;
    fold = new Spring(0);
    lift = new Spring(0);
    constructor(title, options = {}) {
        this.title = title;
        this.at = options.at ?? vec2(80, 80);
        this.width = options.width ?? 280;
        this.open = options.open ?? true;
        this.closable = options.closable ?? false;
        this.presence = new Spring(this.open ? 1 : 0);
    }
    /** @internal How far shown and folded, how far lifted while `held`, and whether anything still moves. */
    frame(theme, dt, held) {
        let moving = this.presence.step(this.open ? 1 : 0, motionTuning(theme, this.open ? tuning(0.44, 0.7) : tuning(0.26, 1)), dt);
        moving = this.fold.step(this.folded ? 1 : 0, motionTuning(theme, tuning(0.4, 0.8)), dt) || moving;
        moving = this.lift.step(held ? 1 : 0, Tuning.SMOOTH, dt) || moving;
        return { presence: this.presence.value, fold: this.fold.value, lift: Math.max(this.lift.value, 0), moving };
    }
}

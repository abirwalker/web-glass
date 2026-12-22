import { POINTS, Spring, tuning } from '../animation.js';
import { Rect, vec2 } from '../geometry.js';
import { motionTuning } from './thumb.js';
import { DragGroup } from './drag-drop.js';
const ROW = 38;
const PITCH = ROW + 2;
export class NavList {
    entries;
    /** Show trailing grips for drag and drop and keyboard reordering. */
    reorderable = false;
    /** @internal */
    moves = new DragGroup();
    index = 0;
    slide;
    constructor(items, selected = 0) {
        if (!items.length)
            throw new RangeError('NavList needs at least one item');
        this.entries = items;
        this.selected = selected;
        this.slide = new Spring(this.index * PITCH);
    }
    get items() {
        return this.entries;
    }
    /** @internal Keep selection on the same item without modifying the caller's array. */
    move({ from, to }) {
        const selected = this.items[this.selected];
        const next = [...this.items];
        next.splice(to, 0, ...next.splice(from, 1));
        this.entries = next;
        this.selected = next.indexOf(selected);
    }
    get selected() {
        return this.index;
    }
    set selected(value) {
        if (Number.isFinite(value))
            this.index = Math.max(0, Math.min(this.items.length - 1, Math.round(value)));
    }
    height() {
        return (this.items.length - 1) * PITCH + ROW;
    }
    /** @internal */
    row(rect, index) {
        return Rect.fromMinSize(rect.min.add(vec2(0, index * PITCH)), vec2(rect.width(), ROW));
    }
    /** @internal */
    frame(rect, theme, dt) {
        const moving = this.slide.stepWithin(this.index * PITCH, motionTuning(theme, tuning(0.34, 0.78)), dt, POINTS);
        const stretch = Math.min(Math.abs(this.slide.velocity / PITCH) * 0.9, 9);
        const highlight = this.row(rect, 0).translate(vec2(0, this.slide.value)).expand2(vec2(-0.2 * stretch, 0.35 * stretch));
        return { highlight, moving };
    }
}

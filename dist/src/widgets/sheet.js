/**
 * Modal sheets: a glass panel over a dimmed scrim on the `modal` layer, centered or rising from
 * the bottom edge. {@link Ui.sheet} draws it, traps Tab focus inside it, and returns focus to
 * what opened it on close.
 */
import { newKey } from '../adapt.js';
import { POINTS, Spring, tuning } from '../animation.js';
import { lerp, Rect, smoothstep, vec2 } from '../geometry.js';
import { Button } from './button.js';
import { ScrollArea } from './scroll.js';
import { motionTuning } from './thumb.js';
export const SHEET_RADIUS = 28;
const SCREEN_MARGIN = 24;
const BOTTOM_MARGIN = 12;
export class Sheet {
    /** Whether it is open. Set it, or call {@link Sheet.show} / {@link Sheet.close}. */
    open = false;
    title;
    width;
    maxHeight;
    placement;
    dismissible;
    closeButton;
    /** @internal Key of the glass for backdrop adaptation. */
    key = newKey();
    /** @internal Scrolls content taller than the sheet's maximum height. */
    scroller = new ScrollArea({ fade: 14, padding: { x: 24, y: 18 }, corner: SHEET_RADIUS });
    /** @internal Retained close button in the header. */
    closeBtn = new Button('', { icon: 'Close', size: 'small' });
    /** @internal Control that had focus or was clicked when the sheet opened. */
    opener = null;
    /** @internal Whether the sheet was open on the previous frame. */
    wasOpen = false;
    t = new Spring(0);
    h = new Spring();
    measured = 180;
    live = false;
    age = 0;
    constructor(options = {}) {
        this.title = options.title ?? '';
        this.width = options.width ?? 420;
        this.maxHeight = options.maxHeight ?? null;
        this.placement = options.placement ?? 'center';
        this.dismissible = options.dismissible ?? true;
        this.closeButton = options.closeButton ?? (this.dismissible && this.title.length > 0);
    }
    show() {
        this.open = true;
    }
    close() {
        this.open = false;
    }
    toggle() {
        this.open = !this.open;
    }
    /** How far it has opened, from 0 to 1. */
    progress() {
        return this.live ? Math.min(Math.max(this.t.value, 0), 1) : 0;
    }
    /** Whether it opened before this frame, so the press that opened it does not close it. */
    settled() {
        return this.open && this.age > 1;
    }
    /** Steps the sheet towards open or closed inside `screen`. `null` once it is closed and gone. */
    frame(screen, theme, dt) {
        const open = this.open;
        if (!open && !this.live)
            return null;
        if (open && !this.live) {
            this.t = new Spring(0);
            this.h = new Spring();
            this.live = true;
            this.age = 0;
        }
        this.age++;
        const margin = this.placement === 'bottom' ? BOTTOM_MARGIN : SCREEN_MARGIN;
        const maxW = Math.max(screen.width() - margin * 2, 160);
        const maxH = Math.max(Math.min(this.maxHeight ?? screen.height() - margin * 2, screen.height() - margin * 2), 120);
        const width = Math.min(this.width, maxW);
        const targetH = Math.min(Math.max(this.measured, 80), maxH);
        const fadeT = open ? tuning(0.38, 0.84) : tuning(0.26, 1);
        let moving = this.t.step(open ? 1 : 0, motionTuning(theme, fadeT), dt);
        moving = this.h.stepWithin(targetH, motionTuning(theme, tuning(0.32, 0.9)), dt, POINTS) || moving;
        if (!open && (!moving || this.t.value < 0.01)) {
            this.live = false;
            return null;
        }
        const t = Math.min(Math.max(this.t.value, 0), 1);
        const height = Math.min(Math.max(this.h.value, 80), maxH);
        const rest = placeSheet(screen, vec2(width, height), this.placement);
        let shape = rest;
        if (!theme.reduceMotion) {
            if (this.placement === 'bottom') {
                const drop = (height + BOTTOM_MARGIN + 20) * (1 - t);
                shape = rest.translate(vec2(0, drop));
            }
            else {
                const scale = lerp(0.94, 1, t);
                shape = rest.translate(vec2(0, 22 * (1 - t))).scaleFromCenter(scale, scale);
            }
        }
        return {
            shape,
            radius: this.placement === 'bottom' ? 32 : SHEET_RADIUS,
            presence: smoothstep(0, 0.5, t),
            scrim: smoothstep(0, 0.85, t),
            show: smoothstep(0.12, 0.8, t),
            moving,
        };
    }
    /** Takes the total height the sheet wants. Returns `true` when it changed enough to follow. */
    measure(height) {
        if (Math.abs(height - this.measured) <= 0.5)
            return false;
        this.measured = height;
        return true;
    }
}
/** Final resting rectangle of a sheet of `size` inside `screen`. */
export function placeSheet(screen, size, placement) {
    const x = screen.center().x - size.x * 0.5;
    const y = placement === 'bottom'
        ? screen.max.y - BOTTOM_MARGIN - size.y
        : screen.center().y - size.y * 0.5;
    const margin = placement === 'bottom' ? BOTTOM_MARGIN : SCREEN_MARGIN;
    return Rect.fromMinSize(vec2(x, y), size).clampInside(screen.shrink(margin));
}

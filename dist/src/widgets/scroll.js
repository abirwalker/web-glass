/**
 * A scroll area, ported from rust-glass's ScrollArea, with touch scrolling added in the
 * way iOS scrolls: the content follows the finger, keeps gliding after a flick and slows down,
 * and past either end it stretches with resistance and springs back.
 *
 * rust-glass leaves momentum to the system's trackpad events. Browsers send those as wheel
 * events too, with their own glide, so wheel input is only smoothed here; a finger or pen drag
 * gets the glide from this class.
 */
import { Spring, Tuning, tuning } from '../animation.js';
import { rubberBand } from './thumb.js';
/** Points between the scroll bar and the area's right edge. */
export const BAR_INSET = 4;
/** Width of the scroll bar, wider while the pointer is on it. */
export const BAR_WIDTH = 4;
/**
 * Room above and below the scroll bar's track. In a rounded corner it starts where the curve has
 * moved in past the bar, plus a margin, so the bar never pokes out of it.
 */
export function barEnds(corner) {
    const r = Math.max(corner, 0);
    const x = r - BAR_INSET - BAR_WIDTH;
    // Continuous corners curve in further than circles, by up to about a fifth of the radius.
    const curve = x > 0 ? r - Math.sqrt(r * r - x * x) : r;
    return Math.max(6, curve * 1.2 + 6);
}
/** Seconds the bar stays after the content stops, before it fades. */
export const BAR_REST = 0.9;
// iOS's normal deceleration rate, 0.998 per millisecond, as an exponential rate per second.
const GLIDE = -Math.log(0.998) * 1000;
// Past an end the glide dies at this rate and the stretch returns at RETURN.
const OVER_GLIDE = 14;
const RETURN = 9;
const SETTLE = tuning(0.17, 1);
const WHEEL_MOTION = tuning(0.24, 1);
// Velocity from the finger's last stretch of movement, so the flick, not the whole drag, counts.
const SAMPLE_WINDOW = 0.1;
/** Motion, bounds and scrollbar state along one axis. */
export class ScrollAxis {
    /** @internal Where on the scroll bar the pointer holds it. */
    barGrab = 0;
    spring = new Spring(0);
    motion = SETTLE;
    // Where the content is headed, before the stretch at the ends is applied.
    target = 0;
    content = 0;
    view = 0;
    velocity = 0;
    dragging = false;
    grabOffset = 0;
    grabY = 0;
    samples = [];
    barSpring = new Spring(0);
    wideSpring = new Spring(0);
    lastMove = -Infinity;
    /** How far the content is scrolled, in points. */
    get offset() {
        return this.spring.value;
    }
    /** How far the content can scroll, in points. */
    max() {
        return Math.max(this.content - this.view, 0);
    }
    /** Whether a finger or the bar is dragging the content. */
    isDragging() {
        return this.dragging;
    }
    /** Records the viewport and content lengths, as laid out this frame. */
    measure(view, content) {
        const changed = Math.abs(content - this.content) > 0.5 || Math.abs(view - this.view) > 0.5;
        this.view = view;
        this.content = content;
        return changed;
    }
    /** Scrolls by `delta` points from a wheel or trackpad, positive towards the end. */
    wheel(delta, now) {
        if (delta === 0)
            return;
        // From where the content is now, so a wheel during a glide takes over from it smoothly.
        if (this.velocity !== 0)
            this.target = this.spring.value;
        // On reversal, leftover speed can carry the spring past the new destination.
        if (delta * this.spring.velocity < 0)
            this.spring.velocity = 0;
        this.velocity = 0;
        this.target += delta;
        this.motion = WHEEL_MOTION;
        this.lastMove = now;
    }
    /** A finger went down at coordinate `y`: the content stops and follows it. */
    press(y, now) {
        this.dragging = true;
        this.motion = SETTLE;
        this.velocity = 0;
        this.grabOffset = this.unstretch(this.spring.value);
        this.target = this.grabOffset;
        this.grabY = y;
        this.samples = [{ t: now, y }];
        this.lastMove = now;
    }
    /** The finger moved along this axis. */
    drag(y, now) {
        if (!this.dragging)
            return;
        this.target = this.grabOffset + (this.grabY - y);
        this.samples.push({ t: now, y });
        while (this.samples.length > 2 && now - this.samples[0].t > SAMPLE_WINDOW)
            this.samples.shift();
        this.lastMove = now;
    }
    /** The finger lifted: the content glides on with the speed it had. */
    release(now) {
        if (!this.dragging)
            return;
        this.dragging = false;
        const first = this.samples[0];
        const last = this.samples[this.samples.length - 1];
        const span = last.t - first.t;
        // A finger that came to rest before lifting does not fling.
        const still = now - last.t > 0.06;
        this.velocity = span > 0.005 && !still ? Math.max(Math.min((first.y - last.y) / span, 8000), -8000) : 0;
        this.samples = [];
    }
    /** A cancelled gesture must not start a fling. */
    cancel() {
        this.dragging = false;
        this.samples = [];
        this.velocity = 0;
    }
    /** Moves the content to `offset` at once, as dragging the scroll bar does. */
    jump(offset, now) {
        this.motion = SETTLE;
        this.velocity = 0;
        this.target = Math.min(Math.max(offset, 0), this.max());
        this.spring.set(this.target);
        this.lastMove = now;
    }
    /** Scrolls just far enough that the span from `top` to `bottom`, in content points, shows. */
    reveal(top, bottom, margin, now) {
        const start = this.target + margin;
        const end = this.target + this.view - margin;
        const shift = top < start ? top - start : bottom > end ? Math.min(bottom - end, top - start) : 0;
        if (shift === 0)
            return;
        this.spring.velocity = 0;
        this.motion = SETTLE;
        this.velocity = 0;
        this.target = Math.min(Math.max(this.target + shift, 0), this.max());
        this.lastMove = now;
    }
    /** Advances by `dt` seconds. Hovering or holding the bar keeps it shown. */
    frame(dt, now, reduceMotion, barEngaged) {
        const max = this.max();
        const limit = reduceMotion ? 0.5 : 46;
        let moving = false;
        if (!this.dragging) {
            if (reduceMotion) {
                this.velocity = 0;
                this.target = Math.min(Math.max(this.target, 0), max);
            }
            if (this.velocity !== 0) {
                this.target += this.velocity * dt;
                const outside = this.target < 0 || this.target > max;
                this.velocity *= Math.exp(-dt * (outside ? OVER_GLIDE : GLIDE));
                if (Math.abs(this.velocity) < 4)
                    this.velocity = 0;
                this.lastMove = now;
                moving = true;
            }
            const inside = Math.min(Math.max(this.target, 0), max);
            if (this.target !== inside) {
                const back = (this.target - inside) * Math.exp(-dt * RETURN);
                this.target = inside + (Math.abs(back) < 0.2 ? 0 : back);
                moving = true;
            }
        }
        const goal = this.stretch(this.target, max, limit);
        if (reduceMotion || this.dragging || this.velocity !== 0)
            this.spring.set(goal);
        else if (this.spring.stepWithin(goal, this.motion, dt, 0.01)) {
            this.lastMove = now;
            moving = true;
        }
        const shown = barEngaged || now - this.lastMove < BAR_REST;
        if (this.barSpring.step(shown ? 1 : 0, tuning(0.3, 1), dt))
            moving = true;
        if (this.wideSpring.step(barEngaged ? 1 : 0, Tuning.SNAP, dt))
            moving = true;
        return { offset: this.spring.value, max, bar: this.barSpring.value, wide: this.wideSpring.value, moving: moving || this.dragging };
    }
    /** The offset shown for `target`: past the ends only part of the pull shows, as on iOS. */
    stretch(target, max, limit) {
        const inside = Math.min(Math.max(target, 0), max);
        return inside + rubberBand(target - inside, limit);
    }
    // A finger that grabs content while it stretches holds it where it shows.
    unstretch(shown) {
        const max = this.max();
        const inside = Math.min(Math.max(shown, 0), max);
        const over = shown - inside;
        if (over === 0)
            return shown;
        // rubberBand(d, L) = sign(d)·(1 − 1/(0.55|d|/L + 1))·L, solved for d.
        const limit = 46;
        const f = Math.min(Math.abs(over) / limit, 0.95);
        return inside + Math.sign(over) * ((1 / (1 - f) - 1) * limit) / 0.55;
    }
}
/** Existing offset, max() and jump() refer to vertical movement. Use `area.x` for horizontal movement. */
export class ScrollArea extends ScrollAxis {
    axis;
    contentWidth;
    height;
    fade;
    padding;
    corner;
    horizontal;
    get x() {
        return this.horizontal ??= new ScrollAxis();
    }
    constructor(options = {}) {
        super();
        this.axis = options.axis ?? 'vertical';
        this.contentWidth = options.contentWidth ?? 0;
        this.height = options.height;
        this.fade = options.fade ?? 0;
        this.padding = options.padding ?? { x: 0, y: 0 };
        this.corner = options.corner ?? 0;
    }
}

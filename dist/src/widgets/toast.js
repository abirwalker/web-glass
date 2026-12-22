/**
 * Toasts: non-modal floating glass notifications on the `toast` layer that stack, pause on hover,
 * auto-dismiss via timed wakes (zero idle frames), and announce politely to screen readers without
 * stealing focus. {@link Ui.toast} draws them.
 */
import { newKey } from '../adapt.js';
import { POINTS, Spring, tuning } from '../animation.js';
import { lerp, Rect, smoothstep, vec2 } from '../geometry.js';
import { Button } from './button.js';
import { motionTuning } from './thumb.js';
const EDGE_MARGIN = 18;
const SCREEN_MARGIN = 16;
export class Toast {
    placement;
    duration;
    maxVisible;
    gap;
    inset;
    nextId = 1;
    entries = [];
    constructor(options = {}) {
        this.placement = options.placement ?? 'top';
        this.duration = options.duration ?? 3.5;
        this.maxVisible = Math.max(options.maxVisible ?? 3, 1);
        this.gap = options.gap ?? 8;
        this.inset = options.inset ?? EDGE_MARGIN;
    }
    /** Shows a toast and returns its id, which {@link Ui.toast} returns if its action is clicked. */
    show(message, options = {}) {
        const id = this.nextId++;
        const duration = options.duration ?? this.duration;
        const action = options.action ? new Button(options.action, { kind: 'plain', size: 'small' }) : null;
        const dismissible = options.dismissible ?? (duration <= 0 && !action);
        const closeBtn = dismissible ? new Button('', { icon: 'Close', size: 'small' }) : null;
        this.entries.unshift({
            id,
            key: newKey(),
            message,
            icon: options.icon ?? null,
            iconColor: options.iconColor ?? null,
            action,
            closeBtn,
            open: true,
            size: vec2(220, 44),
            remaining: duration > 0 ? duration : Infinity,
            lastTick: null,
            hovered: false,
            t: new Spring(0),
            y: new Spring(),
        });
        // Dismiss oldest open toasts past maxVisible so the stack stays bounded.
        let openSeen = 0;
        for (const e of this.entries) {
            if (!e.open)
                continue;
            openSeen++;
            if (openSeen > this.maxVisible)
                e.open = false;
        }
        return id;
    }
    /** Dismisses toast `id`, or all open toasts when `id` is omitted. */
    dismiss(id) {
        for (const e of this.entries) {
            if (id === undefined || e.id === id)
                e.open = false;
        }
    }
    /** Number of currently open toasts. */
    count() {
        let n = 0;
        for (const e of this.entries)
            if (e.open)
                n++;
        return n;
    }
    /** Whether toast `id` is still open (not yet dismissed). */
    has(id) {
        return this.entries.some(e => e.id === id && e.open);
    }
    /** @internal Updates whether the pointer is over toast `id`. Returns `true` when hover changed. */
    setHovered(id, hovered) {
        const e = this.entries.find(item => item.id === id);
        if (!e || e.hovered === hovered)
            return false;
        e.hovered = hovered;
        return true;
    }
    /** @internal Takes the measured pill size of toast `id`. Returns `true` when it changed. */
    measure(id, size) {
        const e = this.entries.find(item => item.id === id);
        if (!e)
            return false;
        if (Math.abs(e.size.x - size.x) <= 0.5 && Math.abs(e.size.y - size.y) <= 0.5)
            return false;
        e.size = size;
        return true;
    }
    /** Steps springs and timers for all live toasts inside `screen`. */
    frame(screen, theme, now, dt) {
        if (!this.entries.length)
            return { items: [], moving: false, nextWake: Infinity };
        let moving = false;
        let nextWake = Infinity;
        let cursor = this.placement === 'top' ? screen.min.y + this.inset : screen.max.y - this.inset;
        const kept = [];
        const items = [];
        for (const e of this.entries) {
            if (e.open && e.remaining < Infinity) {
                // Real clock delta lets a sleeping frame loop dismiss on time without per-frame wakes.
                if (e.lastTick !== null && !e.hovered)
                    e.remaining -= Math.max(now - e.lastTick, 0);
                e.lastTick = now;
                if (e.remaining <= 0)
                    e.open = false;
                else if (!e.hovered)
                    nextWake = Math.min(nextWake, e.remaining);
            }
            else {
                e.lastTick = now;
            }
            const targetY = this.placement === 'top' ? cursor : cursor - e.size.y;
            if (e.open) {
                cursor = this.placement === 'top' ? cursor + e.size.y + this.gap : cursor - e.size.y - this.gap;
            }
            const fadeT = e.open ? tuning(0.34, 0.84) : tuning(0.24, 1);
            let itemMoving = e.t.step(e.open ? 1 : 0, motionTuning(theme, fadeT), dt);
            itemMoving = e.y.stepWithin(targetY, motionTuning(theme, tuning(0.34, 0.86)), dt, POINTS) || itemMoving;
            if (!e.open && (!itemMoving || e.t.value < 0.01))
                continue;
            kept.push(e);
            moving ||= itemMoving;
            const t = Math.min(Math.max(e.t.value, 0), 1);
            const maxW = Math.max(screen.width() - SCREEN_MARGIN * 2, 120);
            const width = Math.min(e.size.x, maxW);
            const rest = Rect.fromMinSize(vec2(screen.center().x - width * 0.5, e.y.value), vec2(width, e.size.y))
                .clampInside(screen.shrink(SCREEN_MARGIN));
            let shape = rest;
            if (!theme.reduceMotion) {
                const shift = (this.placement === 'top' ? -18 : 18) * (1 - t);
                const scale = lerp(0.92, 1, t);
                shape = rest.translate(vec2(0, shift)).scaleFromCenter(scale, scale);
            }
            items.push({
                id: e.id,
                key: e.key,
                message: e.message,
                icon: e.icon,
                iconColor: e.iconColor,
                action: e.action,
                closeBtn: e.closeBtn,
                open: e.open,
                shape,
                presence: smoothstep(0, 0.55, t),
                show: smoothstep(0.1, 0.78, t),
            });
        }
        this.entries = kept;
        return { items, moving, nextWake };
    }
}

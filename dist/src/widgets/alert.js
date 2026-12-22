/**
 * Modal alerts: a compact glass dialog on the `modal` layer for confirmations and notices, with
 * wrapped title and message text and one or more action buttons. {@link Ui.alert} draws it.
 */
import { newKey } from '../adapt.js';
import { POINTS, Spring, tuning } from '../animation.js';
import { Color } from '../color.js';
import { lerp, Rect, smoothstep, vec2 } from '../geometry.js';
import { Button } from './button.js';
import { ScrollArea } from './scroll.js';
import { motionTuning } from './thumb.js';
const ALERT_RADIUS = 28;
const SCREEN_MARGIN = 16;
export class Alert {
    /** Whether it is open. Set it, or call {@link Alert.show} / {@link Alert.close}. */
    open = false;
    title;
    message;
    icon;
    width;
    escapeCancels;
    actions;
    /** @internal Retained buttons corresponding to {@link Alert.actions}. */
    buttons;
    /** @internal Key of the glass for backdrop adaptation. */
    key = newKey();
    /** @internal Scrolls long messages when the alert hits its maximum height. */
    scroller = new ScrollArea({ fade: 10, padding: { x: 0, y: 0 }, corner: 12 });
    /** @internal Control that had focus or was clicked when the alert opened. */
    opener = null;
    /** @internal Whether the alert was open on the previous frame. */
    wasOpen = false;
    t = new Spring(0);
    h = new Spring();
    measured = 160;
    live = false;
    age = 0;
    constructor(options) {
        this.title = options.title;
        this.message = options.message ?? '';
        this.icon = options.icon ?? null;
        this.width = options.width ?? 310;
        this.escapeCancels = options.escapeCancels ?? true;
        const actions = options.actions?.length ? options.actions : [{ label: 'OK', kind: 'default' }];
        this.actions = actions;
        this.buttons = actions.map(a => {
            const kind = a.kind ?? 'default';
            if (kind === 'destructive')
                return new Button(a.label, { kind: 'tinted', tint: Color.RED });
            if (kind === 'cancel')
                return new Button(a.label, { kind: 'glass' });
            return new Button(a.label, { kind: 'prominent' });
        });
    }
    show() {
        this.open = true;
    }
    close() {
        this.open = false;
    }
    /** How far it has opened, from 0 to 1. */
    progress() {
        return this.live ? Math.min(Math.max(this.t.value, 0), 1) : 0;
    }
    /** Whether it opened before this frame, so the press that opened it does not dismiss it. */
    settled() {
        return this.open && this.age > 1;
    }
    /** Steps the alert towards open or closed inside `screen`. `null` once it is closed and gone. */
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
        const maxW = Math.max(screen.width() - SCREEN_MARGIN * 2, 180);
        const maxH = Math.max(screen.height() - SCREEN_MARGIN * 2, 120);
        const width = Math.min(this.width, maxW);
        const targetH = Math.min(Math.max(this.measured, 96), maxH);
        const fadeT = open ? tuning(0.32, 0.84) : tuning(0.22, 1);
        let moving = this.t.step(open ? 1 : 0, motionTuning(theme, fadeT), dt);
        moving = this.h.stepWithin(targetH, motionTuning(theme, tuning(0.28, 0.92)), dt, POINTS) || moving;
        if (!open && (!moving || this.t.value < 0.01)) {
            this.live = false;
            return null;
        }
        const t = Math.min(Math.max(this.t.value, 0), 1);
        const height = Math.min(Math.max(this.h.value, 96), maxH);
        const rest = Rect.fromCenterSize(screen.center(), vec2(width, height)).clampInside(screen.shrink(SCREEN_MARGIN));
        const scale = theme.reduceMotion ? 1 : lerp(0.92, 1, t);
        const shape = scale === 1 ? rest : rest.scaleFromCenter(scale, scale);
        return {
            shape,
            radius: ALERT_RADIUS,
            presence: smoothstep(0, 0.5, t),
            scrim: smoothstep(0, 0.85, t),
            show: smoothstep(0.1, 0.78, t),
            moving,
        };
    }
    /** Takes the total height the alert wants. Returns `true` when it changed enough to follow. */
    measure(height) {
        if (Math.abs(height - this.measured) <= 0.5)
            return false;
        this.measured = height;
        return true;
    }
}

/**
 * Segmented control, ported from rust-glass's widgets/segmented.rs. Pick one of a few options.
 * The selected label is drawn inside the thumb and seen through it, so it bends and splits at
 * the rim while the thumb moves.
 *
 * Driven like {@link Slider}. Text is the caller's: give the control a way to measure a label,
 * and draw the labels as {@link SegmentedFrame} says, the quiet ones outside the thumb and the
 * loud ones clipped to it, both under the glass.
 */
import { Spring, tuning, Tuning } from '../animation.js';
import { Color } from '../color.js';
import { lerp, Rect, vec2 } from '../geometry.js';
import { motionTuning, rubberBand, Thumb, thumbGlass, thumbRect } from './thumb.js';
export class Segmented {
    selected;
    labels;
    scale;
    fit;
    knob;
    trackColor;
    measure;
    thumb = new Thumb();
    cellWidth = new Spring();
    held = false;
    pressed = false;
    released = false;
    pointer = 0;
    origin = 0;
    grab = null;
    nudges = 0;
    constructor(labels, selected, measure, options = {}) {
        this.labels = labels;
        this.selected = selected;
        this.measure = measure;
        this.scale = options.scale ?? 1;
        this.fit = options.fit ?? false;
        this.knob = options.knob ?? null;
        this.trackColor = options.track ?? null;
    }
    fontSize() {
        return 12.8 * this.scale;
    }
    naturalWidths() {
        return this.labels.map(l => this.measure(l, this.fontSize()) + 36 * this.scale);
    }
    /** The size that fits the labels, in points. */
    size() {
        const natural = this.naturalWidths();
        const total = this.fit ? natural.reduce((a, b) => a + b, 0) : Math.max(0, ...natural) * Math.max(this.labels.length, 1);
        return vec2(total, 34 * this.scale);
    }
    /** The pointer went down at `x`, in points. Hit testing is up to the caller. */
    press(x) {
        this.held = true;
        this.pressed = true;
        this.pointer = x;
        this.origin = x;
    }
    /** The held pointer moved to `x`. */
    drag(x) {
        this.pointer = x;
    }
    /** The pointer went up at `x`. */
    release(x) {
        if (!this.held)
            return;
        this.pointer = x;
        this.held = false;
        this.released = true;
    }
    /** Whether the pointer holds the control. */
    isHeld() {
        return this.held;
    }
    /** Selects the next (`1`) or previous (`-1`) option, as the arrow keys do. */
    nudge(direction) {
        this.nudges += direction;
    }
    /** Applies the input since the last frame and returns what to draw. `rect` is the control's box. */
    frame(rect, theme, surface, dt, ppp) {
        const k = this.scale;
        const h = rect.height();
        const n = Math.max(this.labels.length, 1);
        const w = rect.width();
        let widths;
        if (this.fit) {
            const natural = this.naturalWidths();
            const total = natural.reduce((a, b) => a + b, 0) || 1;
            widths = natural.map(x => (x * w) / total);
        }
        else {
            widths = Array.from({ length: n }, () => w / n);
        }
        let x = rect.min.x;
        const cells = widths.map(cw => {
            const c = Rect.fromMinSize(vec2(x, rect.min.y), vec2(cw, h));
            x += cw;
            return c;
        });
        const before = Math.min(this.selected, n - 1);
        this.selected = before;
        const ox = rect.min.x;
        const first = cells[0].center().x - ox;
        const last = cells[n - 1].center().x - ox;
        const limit = 8 * k;
        const nearest = (at) => {
            let best = 0;
            cells.forEach((c, i) => {
                if (Math.abs(c.center().x - ox - at) < Math.abs(cells[best].center().x - ox - at))
                    best = i;
            });
            return best;
        };
        // Grabbing the thumb keeps the offset to the pointer; a press beside it carries its center.
        let dragged = null;
        if (this.held) {
            if (this.pressed) {
                const off = this.pointer - ox - this.thumb.pos.value;
                this.grab = Math.abs(off) < limit * 2.5 ? off : 0;
            }
            if (this.grab !== null) {
                const at = this.pointer - ox - this.grab;
                const inside = Math.min(Math.max(at, first), last);
                dragged = inside + rubberBand(at - inside, limit);
            }
        }
        else {
            this.grab = null;
        }
        if (this.released) {
            const p = this.pointer;
            const moved = Math.abs(p - this.origin) > 4;
            const hit = cells.findIndex(c => p >= c.min.x && p < c.max.x);
            this.selected = moved ? nearest(this.thumb.pos.value) : hit >= 0 ? hit : nearest(p - ox);
        }
        this.selected = Math.min(Math.max(this.selected + this.nudges, 0), n - 1);
        this.nudges = 0;
        const wasPressed = this.pressed;
        this.pressed = false;
        this.released = false;
        const changed = before !== this.selected;
        const target = dragged ?? cells[this.selected].center().x - ox;
        // Interpolate the resting width while travelling between cells.
        this.cellWidth.step(cells[nearest(target)].width(), motionTuning(theme, Tuning.SMOOTH), dt);
        const cellW = this.cellWidth.value;
        // The thumb sits half a point inside the track, rounded to whole pixels so the snapped thumb
        // has the same gap above and below.
        const inset = Math.max(Math.round(0.5 * k * ppp), 1) / ppp;
        const rest = vec2(cellW, h - 2 * inset);
        const lifted = vec2(cellW * 1.07 + 4 * k, h * 1.34);
        const follow = dragged !== null && !wasPressed ? tuning(0.13, 0.9) : tuning(0.36, 0.8);
        // A tap: hop into the lens for the trip.
        if (changed && this.thumb.lift.value < 0.3)
            this.thumb.lift.value = 0.31;
        const f = this.thumb.step(theme, dt, target, follow, this.held, rest, lifted);
        const thumb = thumbRect(vec2(ox + this.thumb.pos.value, rect.center().y), f, ppp);
        const lift = Math.min(Math.max(f.lift, 0), 1);
        const knob = this.knob ?? (surface.darkness() > 0.5 ? Color.gray(0.42) : Color.WHITE);
        // The face is painted as a separate platter below the labels, so the labels stay sharp on
        // top of it and both bend in the lens.
        const g = thumbGlass(theme, thumb, f, knob, k);
        const m = g.material;
        g.material = {
            ...m,
            tint: null,
            blur: 0,
            refraction: m.refraction * 0.72,
            depth: m.depth * 0.55,
            dispersion: m.dispersion * 0.06,
            darkEdge: m.darkEdge * 0.1,
            innerGlow: m.innerGlow * 1.9,
            shadow: m.shadow * 0.48,
            shadowRadius: m.shadowRadius * (1 + 0.7 * lift),
            shadowY: m.shadowY * (1 + 0.9 * lift),
            shadowTint: m.shadowTint * 0.3,
            saturation: 1,
            lightRange: [0, m.lightRange[1]],
            darkRange: [0, m.darkRange[1]],
        };
        // How much of the platter stays under the lifted lens.
        const clear = lerp(0.68, 0.92, theme.tintAboveDefault());
        return {
            track: rect,
            trackColor: this.trackColor ?? surface.fillColor(),
            cells,
            fontSize: this.fontSize(),
            quietColor: surface.secondaryColor().fade(0.78),
            faceColor: knob.fade(lerp(1, clear, lift)),
            loudColor: Color.BLACK.lerp(Color.WHITE, surface.darkness()),
            grow: 1 + 0.15 * lift,
            thumb,
            glass: g,
            moving: f.moving,
        };
    }
}

/**
 * Press response shared by buttons and other controls, ported from rust-glass's widgets/press.rs:
 * the surface swells, stretches towards the pointer and lights up where it was pressed.
 *
 * Pass it pointer input, call {@link Press.frame} once per frame with the control's rectangle at
 * rest, and draw the control at the rectangle it returns.
 */
import { Spring, Spring2d, Tuning, tuning } from '../animation.js';
import { Rect, Vec2, vec2 } from '../geometry.js';
import { motionTuning, rubberBand } from './thumb.js';
export class Press {
    press = new Spring(0);
    pull = new Spring2d(Vec2.ZERO);
    hover = new Spring(0);
    glow = new Spring(0);
    // Where the pointer went down, from the center of the control.
    glowAt = Vec2.ZERO;
    held = false;
    pressedNow = false;
    hovered = false;
    pointer = null;
    origin = Vec2.ZERO;
    /** The pointer went down at `p`, on the control. */
    down(p) {
        this.held = true;
        this.pressedNow = true;
        this.hovered = true;
        this.pointer = p;
        this.origin = p;
    }
    /** The pointer moved to `p`; `inside` tells if it is over the control. */
    move(p, inside) {
        this.pointer = p;
        this.hovered = inside;
    }
    /** The pointer went up. */
    up() {
        this.held = false;
    }
    isHeld() {
        return this.held;
    }
    /** The step for `rest`, the rectangle of the control. `strength` scales the effect; 0 turns it off. */
    frame(rest, theme, dt, strength = 1) {
        const held = this.held;
        const motion = theme.reduceMotion ? 0 : strength;
        let pull = Vec2.ZERO;
        if (held && this.pointer) {
            const d = this.pointer.sub(this.origin);
            const limit = Math.min(Math.max(rest.height() * 0.42, 8), 18);
            pull = vec2(rubberBand(d.x, limit), rubberBand(d.y, limit));
        }
        const inside = held && this.hovered;
        // The release settles with a single soft give rather than a wobble, so labels that grow with
        // the surface do not shake on the way down.
        let shaped = this.press.step(held ? (inside ? 1 : 0.55) : 0, motionTuning(theme, held ? tuning(0.24, 0.78) : tuning(0.4, 0.8)), dt);
        shaped = this.pull.step(pull, motionTuning(theme, tuning(held ? 0.16 : 0.42, 0.62)), dt) || shaped;
        if (held && this.pointer) {
            const from = this.pointer.sub(rest.center());
            if (this.pressedNow || this.glow.value < 0.05)
                this.glowAt = from;
            else {
                // Follows the finger a little, staying on the control.
                const half = rest.size().mul(0.5);
                this.glowAt = this.glowAt.lerp(from.max(half.mul(-1)).min(half), 0.25);
            }
        }
        this.pressedNow = false;
        const glowing = this.glow.step(held ? 1 : 0, held ? tuning(0.16, 1) : tuning(0.55, 1), dt);
        const hovering = this.hover.step(this.hovered ? 1 : 0, Tuning.SNAP, dt);
        const size = rest.size();
        // Grow by a fixed amount rather than a factor, so wide controls do not balloon.
        const grow = Math.min(size.y * 0.16, 7) * this.press.value * motion;
        const p = this.pull.value().mul(motion);
        const stretch = vec2(Math.abs(p.x) * 0.55 - Math.abs(p.y) * 0.22, Math.abs(p.y) * 0.55 - Math.abs(p.x) * 0.22);
        const rect = Rect.fromCenterSize(rest.center().add(p.mul(0.5)), size.add(vec2(grow, grow)).add(stretch).max(vec2(4, 4)));
        const k = rect.width() / Math.max(size.x, 1);
        return {
            // Exact at rest, so edges stay on whole pixels.
            rect: shaped || held ? rect : rest,
            // Content never shrinks below its size at rest, even while the surface gives a little past it.
            scale: 1 + (Math.max(grow, 0) / Math.max(size.y, 1)) * 0.45,
            amount: this.press.value,
            hover: this.hover.value,
            bend: p.x * 0.018,
            glow: this.glow.value > 0.003 && strength > 0
                ? { position: rect.center().add(this.glowAt.mul(k)), strength: Math.min(Math.max(this.glow.value, 0), 1) }
                : null,
            moving: shaped || glowing || hovering,
        };
    }
}
/** Applies a press to the glass of a control: brighter, more bent, a deeper shadow, and the glow. */
export function applyPress(f, glass) {
    const press = Math.max(f.amount, 0);
    glass.brightness = 0.02 * press;
    glass.glowAt = f.glow;
    glass.lightBend = f.bend;
    glass.material = {
        ...glass.material,
        refraction: glass.material.refraction * (1 + 0.25 * press),
        shadow: glass.material.shadow * (1 + 0.35 * press),
    };
}

/**
 * How glass adapts to what is behind it, ported from rust-glass's `Context::backdrop` and
 * `Context::apply_stats`. The renderer measures the brightness and contrast behind each glass
 * element that has a {@link Glass.statKey}. The results come back a frame or two later, and small
 * elements then go from light glass with dark labels to dark glass with light labels as the
 * content behind them darkens. Busy content behind glass deepens its shadow.
 *
 * rust-glass flips between the two once the brightness crosses a threshold, with hysteresis.
 * Here the glass follows the brightness through that band instead, so a light passing behind a
 * button eases it in and out rather than switching it to white glass at once.
 */
import { Spring, tuning } from './animation.js';
import { smoothstep } from './geometry.js';
import { Surface } from './theme.js';
/** The surface for content drawn on glass over `backdrop`. */
export function backdropSurface(backdrop) {
    return Surface.glass(backdrop.darkness);
}
let lastKey = 0;
/** A key for a glass element that keeps it through frames, for {@link Adapter.prepare}. */
export function newKey() {
    return ++lastKey;
}
// Frames an element can go undrawn before its measurement is forgotten.
const KEEP_FRAMES = 1200;
export class Adapter {
    entries = new Map();
    frame = 0;
    theme = null;
    dt = 1 / 60;
    animating = false;
    /** Starts a frame. Call it before any {@link Adapter.prepare}. */
    begin(theme, dt) {
        this.frame++;
        this.theme = theme;
        this.dt = dt;
        this.animating = false;
        if (this.frame % 120 === 0) {
            for (const [k, e] of this.entries)
                if (this.frame - e.used > KEEP_FRAMES)
                    this.entries.delete(k);
        }
    }
    /** A light or dark switch is still fading: draw another frame. */
    moving() {
        return this.animating;
    }
    /**
     * Returns how the element `key` should look. With `adaptive` set it switches between light and
     * dark with the backdrop; without, it keeps the theme's appearance and only its shadow adapts,
     * as large surfaces should.
     */
    backdrop(key, adaptive) {
        const theme = this.theme;
        if (!theme)
            throw new Error('Adapter.begin was not called.');
        let e = this.entries.get(key);
        if (!e) {
            e = { mean: theme.dark ? 0.1 : 0.9, dev: 0, known: false, dark: new Spring(), boost: new Spring(), used: 0 };
            this.entries.set(key, e);
        }
        e.used = this.frame;
        let target = theme.dark ? 1 : 0;
        if (adaptive && theme.adaptive && e.known) {
            // rust-glass's thresholds, the edges of the band the glass goes through. The dark theme
            // keeps dark glass over more of the range.
            const [toDark, toLight] = theme.dark ? [0.62, 0.78] : [0.3, 0.44];
            target = 1 - smoothstep(toDark, toLight, e.mean);
        }
        // The spring smooths the measurements, which arrive a frame or two late, into an ease.
        let moving = e.dark.step(target, tuning(0.5, 1), this.dt);
        moving = e.boost.step(Math.min(e.dev * 4, 1), tuning(0.4, 1), this.dt) || moving;
        if (moving)
            this.animating = true;
        return { darkness: clamp01(e.dark.value), shadowBoost: clamp01(e.boost.value) };
    }
    /** {@link Adapter.backdrop} for `glass`, which it also sets up to be measured. */
    prepare(key, glass, adaptive) {
        const a = this.backdrop(key, adaptive);
        glass.darkness = a.darkness;
        glass.shadowBoost = a.shadowBoost;
        glass.statKey = key;
        return a;
    }
    /** Feeds measurements from the renderer. Returns `true` when a redraw would look different. */
    apply(stats) {
        let changed = false;
        for (const [key, mean, dev] of stats) {
            const e = this.entries.get(key);
            if (!e)
                continue;
            if (!e.known) {
                changed = true;
                e.known = true;
                // The first measurement is adopted without a visible transition.
                if (this.theme?.adaptive)
                    e.dark = new Spring();
            }
            changed ||= Math.abs(e.mean - mean) > 0.012 || Math.abs(e.dev - dev) > 0.02;
            e.mean = mean;
            e.dev = dev;
        }
        return changed;
    }
}
function clamp01(x) {
    return Math.min(Math.max(x, 0), 1);
}

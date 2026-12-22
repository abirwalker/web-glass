/**
 * Floating tab bar, ported from rust-glass's widgets/tab_bar.rs. The selection is a liquid drop:
 * at rest a flat shade of the bar, it swells into a lens while pressed or dragged and flows to
 * the tab it is let go over. The labels under it bend on their own, so the caps of the drop that
 * stand proud of the bar belong to the lens alone.
 *
 * Pass it pointer and key input, call {@link TabBar.frame} once per frame with the bar's center,
 * and draw the result with {@link drawTabBar}.
 */
import { newKey } from '../adapt.js';
import { Spring, tuning } from '../animation.js';
import { Color } from '../color.js';
import { lerp, Rect, vec2, Vec2 } from '../geometry.js';
import { Corner, Glass } from '../material.js';
import { Surface } from '../theme.js';
import { rubberBand, Thumb, ThumbFlex, thumbRect } from './thumb.js';
// Neighbouring selections overlap a little, as the pill is wider than the distance between tabs.
const PITCH = 77;
const PILL = vec2(86, 54);
const PAD = 4;
const BLOB = vec2(112, 77);
const LABEL_SIZE = 10.5;
export class TabBar {
    tabs;
    selected;
    thumb = new Thumb();
    press = new Spring(0);
    glow = new Spring(0);
    key = newKey();
    glowAt = Vec2.ZERO;
    held = false;
    pressed = false;
    released = false;
    pointer = null;
    origin = Vec2.ZERO;
    grab = { off: 0, on: false, drop: false };
    nudges = 0;
    bar = Rect.NOTHING;
    constructor(tabs, selected = 0) {
        this.tabs = tabs;
        this.selected = Math.min(Math.max(selected, 0), Math.max(tabs.length - 1, 0));
    }
    /** Size of the bar, in points. */
    size() {
        return vec2(PITCH * Math.max(this.tabs.length - 1, 0), 0).add(PILL).add(vec2(PAD * 2, PAD * 2));
    }
    /** Where the bar is, from the last frame, for hit testing. */
    rect() {
        return this.bar;
    }
    /** The pointer went down at `p`, on the bar. */
    down(p) {
        this.held = true;
        this.pressed = true;
        this.pointer = p;
        this.origin = p;
    }
    /** The held pointer moved to `p`. */
    move(p) {
        if (this.held)
            this.pointer = p;
    }
    /** The pointer went up at `p`. */
    up(p) {
        if (!this.held)
            return;
        this.held = false;
        this.released = true;
        this.pointer = p;
    }
    isHeld() {
        return this.held;
    }
    /** Selects the next tab (`1`) or the one before (`-1`), as the arrow keys do. */
    nudge(direction) {
        this.nudges += direction;
    }
    /** Applies the input since the last frame and returns what to draw, with the bar centered on `center`. */
    frame(center, theme, dt, ppp, adapter = null) {
        const n = Math.max(this.tabs.length, 1);
        const size = this.size();
        const bar = Rect.fromCenterSize(center, size).snap(ppp);
        this.bar = bar;
        const mid = bar.center();
        const ox = bar.min.x;
        const at = (i) => PAD + PILL.x * 0.5 + PITCH * i;
        const before = this.selected;
        const pos = this.thumb.pos.value;
        // Grabbing the drop keeps the offset to the pointer; a press elsewhere pulls the drop over.
        // Until that pointer moves it is a tap, and the drop glides to the tab rather than racing
        // the finger there.
        const nearest = (x) => Math.min(Math.max(Math.round((x - at(0)) / PITCH), 0), n - 1);
        let dragged = null;
        let tap = false;
        if (this.held && this.pointer) {
            const p = this.pointer.x;
            if (this.pressed) {
                const drop = Math.abs(p - ox - pos) < 25;
                this.grab = { off: drop ? p - ox - pos : 0, on: true, drop };
            }
            if (this.grab.on) {
                tap = !this.grab.drop && Math.abs(p - this.origin.x) <= 4;
                const x = p - ox - this.grab.off;
                const c = Math.min(Math.max(x, at(0)), at(n - 1));
                dragged = tap ? at(nearest(x)) : c + rubberBand(x - c, 10);
            }
        }
        else
            this.grab.on = false;
        if (this.released) {
            const p = this.pointer ? this.pointer.x - ox : pos;
            const moved = Math.abs(p + ox - this.origin.x) > 4;
            this.selected = moved ? nearest(pos) : nearest(p);
        }
        if (this.nudges) {
            this.selected = Math.min(Math.max(this.selected + this.nudges, 0), n - 1);
            this.nudges = 0;
        }
        const pressedNow = this.pressed;
        this.pressed = false;
        this.released = false;
        if (this.selected !== before && this.thumb.lift.value < 0.3)
            this.thumb.lift.value = 0.31;
        const target = dragged ?? at(this.selected);
        const follow = dragged !== null && !pressedNow && !tap ? tuning(0.12, 0.94) : tuning(0.45, 0.85);
        const flex = ThumbFlex.liquid(ThumbFlex.BLOB, theme.blob.liquidity);
        const f = this.thumb.stepFlex(theme, dt, target, follow, this.held, PILL, BLOB, flex);
        const lift = Math.min(Math.max(f.lift, 0), 1);
        // The whole bar swells under the finger, contents included.
        let moving = f.moving;
        moving = this.press.step(this.held ? 1 : 0, tuning(0.3, 0.74), dt) || moving;
        const press = Math.max(this.press.value, 0);
        const [sx, sy] = theme.reduceMotion ? [1, 1] : [1 + 0.04 * press, 1 + 0.03 * press];
        const body = press > 0 ? bar.scaleFromCenter(sx, sy) : bar;
        const toX = (x) => mid.x + (x - size.x * 0.5) * sx;
        const drop = thumbRect(vec2(toX(this.thumb.pos.value), mid.y), f, ppp);
        // Squeezed as a whole, so a tall blob keeps its flat top and bottom.
        const round = Corner.stretched(f.base, lerp(2.18, 2.3, lift));
        // Light under the finger, which stays where it was when let go and fades there.
        moving = this.glow.step(this.held ? 1 : 0, this.held ? tuning(0.16, 1) : tuning(0.5, 1), dt) || moving;
        const glow = this.glow.value;
        if (this.held && this.pointer) {
            const p = this.pointer;
            this.glowAt = vec2(Math.min(Math.max(p.x, body.min.x), body.max.x), Math.min(Math.max(p.y, body.min.y), body.max.y)).sub(mid);
        }
        const glowAt = mid.add(this.glowAt);
        const g = Glass.of(body, Corner.CAPSULE, theme.regular);
        const a = adapter?.prepare(this.key, g, true) ?? { darkness: 0, shadowBoost: 0 };
        if (adapter?.moving())
            moving = true;
        g.glow(glowAt, glow * lerp(0.5, 0.2, a.darkness));
        g.brightness = 0.03 * press;
        const surface = Surface.glass(a.darkness);
        const accent = a.darkness > 0.5 ? theme.accent.lerp(Color.WHITE, 0.15) : theme.accent;
        // At the clearest setting the blob is pure glass. Towards tinted it gets a milky body under
        // the labels and bends less.
        const veil = theme.tabBlobVeil();
        const m = theme.blob;
        const lensMaterial = {
            ...m,
            refraction: m.refraction * (1 - 0.55 * veil),
            pinch: m.pinch * (1 - 0.6 * veil),
            dispersion: m.dispersion * (1 - 0.7 * veil),
            innerGlow: m.innerGlow + 0.1 * veil,
        };
        // The lens stays clear on dark glass, where light would turn it milky.
        const lens = Glass.of(drop, round, lensMaterial).withPresence(lift).glow(glowAt, glow * lerp(0.45, 0.12, a.darkness));
        lens.lightBend = f.bend;
        const l = theme.blobLabels;
        const warp = Glass.of(drop, round, { ...l, refraction: l.refraction * (1 - 0.55 * veil), dispersion: l.dispersion * (1 - 0.7 * veil) }).withPresence(lift);
        warp.lightBend = f.bend;
        return {
            bar: g,
            drop,
            dropCorner: round,
            // A flat shade of the bar at rest, as on iOS 27: slightly darker on light glass, much darker on dark.
            pill: Color.black(lerp(0.09, 0.5, a.darkness)).fade(Math.max(1 - lift * 1.5, 0)),
            milk: Color.WHITE.lerp(Color.gray(0.3), a.darkness).alpha(0.85 * veil * lift),
            lens,
            warp,
            inside: body.expand(-3.5),
            tabs: this.tabs.map((_, i) => vec2(toX(at(i)), mid.y)),
            color: surface.textColor(),
            accent,
            grow: 1 + 0.18 * lift,
            moving: moving || glow > 0.003,
        };
    }
}
/** Draws `f` for `bar`: the bar, the selection, the labels outside and inside the drop, and the drop. */
export function drawTabBar(d, bar, f) {
    const glyphs = d.glyphs;
    const labels = glyphs ? bar.tabs.map(t => glyphs.layout(t.label, { size: LABEL_SIZE, weight: 600 })) : [];
    const draw = (color, k) => {
        bar.tabs.forEach((tab, i) => {
            const m = f.tabs[i];
            d.icon(m.add(vec2(0, -7.5 * k)), 23 * k, tab.icon, color);
            const l = labels[i];
            if (l)
                d.textCentered(Rect.fromCenterSize(m.add(vec2(0, 14.5 * k)), vec2(l.width, l.height)), l, color, k);
        });
    };
    d.addGlass(f.bar);
    d.fill(f.drop, f.dropCorner, f.pill);
    d.fill(f.drop, f.dropCorner, f.milk);
    d.withMask(d.addMask(f.drop, f.dropCorner, true), () => draw(f.color, 1));
    d.addGlass(f.lens);
    d.withMask(d.addMask(f.drop, f.dropCorner), () => draw(f.accent, f.grow));
    d.withMask(d.addMask(f.inside, Corner.CAPSULE, false, { left: 6, top: 6, right: 6, bottom: 6 }), () => d.addGlass(f.warp));
}

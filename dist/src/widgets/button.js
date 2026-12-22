/**
 * Button, ported from rust-glass's widgets/button.rs: a label, an icon, or both. Over content it is glass that swells under the pointer and lights up where it is
 * pressed. On a glass surface it is a fill, as glass on glass muddies both.
 *
 * Pass it pointer and key input, call {@link Button.frame} once per frame with its rectangle, and
 * draw what it returns. Given an {@link Adapter}, a glass button turns dark with light labels
 * over dark content.
 */
import { backdropSurface, newKey } from '../adapt.js';
import { Color } from '../color.js';
import { Rect, vec2 } from '../geometry.js';
import { Corner, Glass } from '../material.js';
import { applyPress, Press } from './press.js';
export class Button {
    label;
    icon;
    kind;
    size;
    tint;
    corner;
    minWidth;
    selected;
    effect = new Press();
    // Keeps the button's backdrop measurement from frame to frame.
    key = newKey();
    rect = Rect.NOTHING;
    constructor(label, options = {}) {
        this.label = label;
        this.icon = options.icon ?? null;
        this.kind = options.kind ?? 'glass';
        this.size = options.size ?? 'regular';
        this.tint = options.tint ?? null;
        this.corner = options.corner ?? Corner.CAPSULE;
        this.minWidth = options.minWidth ?? 0;
        this.selected = options.selected ?? false;
    }
    /** Height, label size, icon size and side padding, in points. */
    metrics(theme) {
        const h = theme.controlHeight;
        if (this.size === 'small')
            return { height: h * 0.8, font: 12, icon: 14, pad: 11 };
        if (this.size === 'large')
            return { height: h * 1.36, font: 16, icon: 21, pad: 22 };
        return { height: h, font: 14, icon: 17, pad: 15 };
    }
    /** Natural size: icon and label with padding on each side, or a circle for an icon alone. */
    measure(theme, measure) {
        const m = this.metrics(theme);
        if (!this.label)
            return vec2(m.height, m.height);
        const content = measure(this.label, m.font) + (this.icon ? m.icon + ICON_GAP : 0);
        return vec2(Math.max(content + m.pad * 2, this.minWidth), m.height);
    }
    /** The pointer went down at `p`. Hit testing is up to the caller. */
    press(p) {
        this.effect.down(p);
    }
    /** The pointer moved to `p`, held or not, so the button can show hover. */
    pointer(p, inside = this.rect.contains(p)) {
        this.effect.move(p, inside);
    }
    /** The pointer went up at `p`. Returns `true` for a click: released over the button. */
    release(p) {
        if (!this.effect.isHeld())
            return false;
        this.effect.up();
        this.effect.move(p, this.rect.contains(p));
        return this.rect.contains(p);
    }
    isHeld() {
        return this.effect.isHeld();
    }
    frame(rect, theme, surface, dt, adapter = null, enabled = true) {
        this.rect = rect;
        const gel = this.effect.frame(rect, theme, dt, enabled ? 1 : 0);
        const accent = theme.accent;
        const fill = this.kind === 'prominent' ? accent
            : this.kind === 'tinted' ? this.tint ?? accent
                : this.selected ? accent : null;
        const m = this.metrics(theme);
        const base = {
            rect: gel.rect, corner: this.corner, labelScale: gel.scale, fontSize: m.font,
            icon: this.icon, iconSize: m.icon, moving: gel.moving,
        };
        if (this.kind === 'plain') {
            return { ...base, fills: [surface.fillColor().fade(gel.hover * 0.8 + gel.amount * 0.8)], glass: null, labelColor: accent };
        }
        if (surface.isGlass) {
            const lit = Color.white(0.05 * gel.hover + 0.08 * Math.max(gel.amount, 0));
            return { ...base, fills: [fill ?? surface.fillColor(), lit], glass: null, labelColor: fill ? Color.WHITE : surface.textColor() };
        }
        let material = this.kind === 'clear' ? theme.clear : theme.regular;
        if (fill)
            material = tinted(material, fill);
        const g = Glass.of(gel.rect, this.corner, material);
        const a = adapter?.prepare(this.key, g, true) ?? { darkness: 0, shadowBoost: 0 };
        applyPress(gel, g);
        return { ...base, fills: [], glass: g, labelColor: fill ? Color.WHITE : backdropSurface(a).textColor() };
    }
}
const ICON_GAP = 7;
/**
 * Where the icon and label of `f` go: side by side, centered on the swollen surface, the gap
 * growing with them. `labelWidth` is the label's width at rest, 0 for none.
 */
export function buttonContent(f, labelWidth) {
    const c = f.rect.center();
    const iw = f.icon ? f.iconSize : 0;
    const gap = f.icon && labelWidth > 0 ? ICON_GAP : 0;
    const k = f.labelScale;
    const x = c.x - ((labelWidth + gap + iw) * k) / 2;
    return {
        iconCenter: vec2(x + (iw * k) / 2, c.y),
        labelCenter: vec2(x + (iw + gap) * k + (labelWidth * k) / 2, c.y),
    };
}
/** `m` filled with `color`, for prominent and tinted buttons. */
export function tinted(m, color) {
    return { ...m, tint: color.alpha(0.86), innerGlow: 0.15, rim: 0.8, shadowTint: 0.7 };
}

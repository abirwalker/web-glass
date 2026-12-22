/**
 * Colors.
 *
 * Components are not premultiplied and are stored in the sRGB encoding.
 * Blending happens in that same space, like desktop compositors and Core
 * Animation do.
 */
/** A remainder that is never negative, like Rust's `rem_euclid`. */
function remEuclid(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
}
/** An RGBA color with components from 0 to 1, in the sRGB encoding. Immutable. */
export class Color {
    /** Red, 0 to 1. */
    r;
    /** Green, 0 to 1. */
    g;
    /** Blue, 0 to 1. */
    b;
    /** Opacity, 0 to 1. */
    a;
    constructor(r, g, b, a) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
    }
    /** Creates a color from red, green, blue and opacity. */
    static rgba(r, g, b, a) {
        return new Color(r, g, b, a);
    }
    /** Creates an opaque color from red, green and blue. */
    static rgb(r, g, b) {
        return new Color(r, g, b, 1);
    }
    /** Creates an opaque color from a `0xRRGGBB` value. */
    static hex(rgb) {
        return Color.rgb(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    }
    /** Creates an opaque gray, from 0 (black) to 1 (white). */
    static gray(level) {
        return Color.rgb(level, level, level);
    }
    /** Creates black with the given opacity. */
    static black(alpha) {
        return new Color(0, 0, 0, alpha);
    }
    /** Creates white with the given opacity. */
    static white(alpha) {
        return new Color(1, 1, 1, alpha);
    }
    /** Fully transparent black. */
    static TRANSPARENT = new Color(0, 0, 0, 0);
    /** Opaque white. */
    static WHITE = Color.rgb(1, 1, 1);
    /** Opaque black. */
    static BLACK = Color.rgb(0, 0, 0);
    /** The system blue. The default accent color. */
    static BLUE = Color.hex(0x0a84ff);
    /** The system green. */
    static GREEN = Color.hex(0x34c759);
    /** The system red. */
    static RED = Color.hex(0xff3b30);
    /** The system orange. */
    static ORANGE = Color.hex(0xff9500);
    /** The system yellow. */
    static YELLOW = Color.hex(0xffcc00);
    /** The system pink. */
    static PINK = Color.hex(0xff2d6f);
    /** The system purple. */
    static PURPLE = Color.hex(0xaf52de);
    /** The system teal. */
    static TEAL = Color.hex(0x30b0c7);
    /** The system indigo. */
    static INDIGO = Color.hex(0x5856d6);
    /** Returns the color with its opacity replaced. */
    alpha(alpha) {
        return new Color(this.r, this.g, this.b, alpha);
    }
    /** Returns the color with its opacity multiplied by `factor`. */
    fade(factor) {
        return new Color(this.r, this.g, this.b, this.a * factor);
    }
    /** Mixes towards `other`: `t` = 0 gives this color, 1 gives `other`. */
    lerp(other, t) {
        return new Color(this.r + (other.r - this.r) * t, this.g + (other.g - this.g) * t, this.b + (other.b - this.b) * t, this.a + (other.a - this.a) * t);
    }
    /** Returns the perceived brightness, from 0 to 1. */
    luma() {
        return 0.299 * this.r + 0.587 * this.g + 0.114 * this.b;
    }
    /** Returns `[r, g, b, a]`. */
    toArray() {
        return [this.r, this.g, this.b, this.a];
    }
    /** Returns the color as `0xRRGGBB`, without opacity. */
    toHex() {
        const byte = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
        return (byte(this.r) << 16) | (byte(this.g) << 8) | byte(this.b);
    }
    equals(other) {
        return this.r === other.r && this.g === other.g && this.b === other.b && this.a === other.a;
    }
    /** Creates an opaque color from hue, saturation and value, each 0 to 1. */
    static fromHsv(hue, saturation, value) {
        const s = saturation;
        const v = value;
        const h = remEuclid(hue, 1) * 6;
        const i = Math.floor(h);
        const f = h - i;
        const p = v * (1 - s);
        const q = v * (1 - s * f);
        const t = v * (1 - s * (1 - f));
        switch (i) {
            case 0: return Color.rgb(v, t, p);
            case 1: return Color.rgb(q, v, p);
            case 2: return Color.rgb(p, v, t);
            case 3: return Color.rgb(p, q, v);
            case 4: return Color.rgb(t, p, v);
            default: return Color.rgb(v, p, q);
        }
    }
    /** Returns hue, saturation and value, each 0 to 1. */
    toHsv() {
        const max = Math.max(this.r, this.g, this.b);
        const min = Math.min(this.r, this.g, this.b);
        const d = max - min;
        let h;
        if (d < 1e-5)
            h = 0;
        else if (max === this.r)
            h = remEuclid((this.g - this.b) / d, 6) / 6;
        else if (max === this.g)
            h = ((this.b - this.r) / d + 2) / 6;
        else
            h = ((this.r - this.g) / d + 4) / 6;
        return [h, max < 1e-5 ? 0 : d / max, max];
    }
}

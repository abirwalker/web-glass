/**
 * Points, sizes and rectangles.
 *
 * All UI code works in logical points. The painter converts to physical
 * pixels with `Context.pixelsPerPoint`.
 */
/** A point or a size in points. Immutable, so values can be shared freely. */
export class Vec2 {
    /** Horizontal component, growing to the right. */
    x;
    /** Vertical component, growing downwards. */
    y;
    constructor(x, y) {
        this.x = x;
        this.y = y;
    }
    /** `(0, 0)`. */
    static ZERO = new Vec2(0, 0);
    /** Creates a vector with both components set to `value`. */
    static splat(value) {
        return new Vec2(value, value);
    }
    /** Returns the length. */
    length() {
        return Math.hypot(this.x, this.y);
    }
    /** Returns a vector of length 1 in the same direction, or zero for a zero vector. */
    normalized() {
        const l = this.length();
        return l > 1e-6 ? this.div(l) : Vec2.ZERO;
    }
    /** Returns the dot product. */
    dot(other) {
        return this.x * other.x + this.y * other.y;
    }
    /** Returns the smaller of each component. */
    min(other) {
        return new Vec2(Math.min(this.x, other.x), Math.min(this.y, other.y));
    }
    /** Returns the larger of each component. */
    max(other) {
        return new Vec2(Math.max(this.x, other.x), Math.max(this.y, other.y));
    }
    /** Returns the absolute value of each component. */
    abs() {
        return new Vec2(Math.abs(this.x), Math.abs(this.y));
    }
    /** Mixes towards `other`: `t` = 0 gives this vector, 1 gives `other`. */
    lerp(other, t) {
        return new Vec2(this.x + (other.x - this.x) * t, this.y + (other.y - this.y) * t);
    }
    add(other) {
        return new Vec2(this.x + other.x, this.y + other.y);
    }
    sub(other) {
        return new Vec2(this.x - other.x, this.y - other.y);
    }
    mul(factor) {
        return new Vec2(this.x * factor, this.y * factor);
    }
    div(divisor) {
        return new Vec2(this.x / divisor, this.y / divisor);
    }
    neg() {
        return new Vec2(-this.x, -this.y);
    }
    equals(other) {
        return this.x === other.x && this.y === other.y;
    }
}
/** Creates a {@link Vec2}. */
export function vec2(x, y) {
    return new Vec2(x, y);
}
/** Mixes two numbers: `t` = 0 gives `a`, 1 gives `b`. */
export function lerp(a, b, t) {
    return a + (b - a) * t;
}
/** Returns 0 below `edge0`, 1 above `edge1`, and a smooth S curve between. */
export function smoothstep(edge0, edge1, x) {
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
    return t * t * (3 - 2 * t);
}
/**
 * An axis aligned rectangle in points, from its top left corner `min` to its
 * bottom right corner `max`. Immutable.
 */
export class Rect {
    /** Top left corner. */
    min;
    /** Bottom right corner. */
    max;
    constructor(min, max) {
        this.min = min;
        this.max = max;
    }
    /** A rectangle larger than any window. Use it as a clip that clips nothing. */
    static EVERYTHING = new Rect(new Vec2(-1e6, -1e6), new Vec2(1e6, 1e6));
    /** An inverted rectangle, the starting point for {@link Rect.union}. */
    static NOTHING = new Rect(new Vec2(1e6, 1e6), new Vec2(-1e6, -1e6));
    /** Creates a rectangle from its top left corner and its size. */
    static fromMinSize(min, size) {
        return new Rect(min, min.add(size));
    }
    /** Creates a rectangle from its center and its size. */
    static fromCenterSize(center, size) {
        const half = size.mul(0.5);
        return new Rect(center.sub(half), center.add(half));
    }
    width() {
        return this.max.x - this.min.x;
    }
    height() {
        return this.max.y - this.min.y;
    }
    size() {
        return this.max.sub(this.min);
    }
    center() {
        return new Vec2((this.min.x + this.max.x) * 0.5, (this.min.y + this.max.y) * 0.5);
    }
    left() {
        return this.min.x;
    }
    right() {
        return this.max.x;
    }
    top() {
        return this.min.y;
    }
    bottom() {
        return this.max.y;
    }
    /** Returns `true` if `point` is inside. The right and bottom edges are outside. */
    contains(point) {
        return point.x >= this.min.x && point.x < this.max.x && point.y >= this.min.y && point.y < this.max.y;
    }
    /** Returns `true` if the two rectangles overlap. */
    intersects(other) {
        return this.min.x < other.max.x && other.min.x < this.max.x &&
            this.min.y < other.max.y && other.min.y < this.max.y;
    }
    /** Returns the overlap of the two rectangles. It is empty, see {@link Rect.isPositive}, when they do not overlap. */
    intersect(other) {
        return new Rect(this.min.max(other.min), this.max.min(other.max));
    }
    /** Returns the smallest rectangle that contains both. */
    union(other) {
        return new Rect(this.min.min(other.min), this.max.max(other.max));
    }
    /** Returns `true` if the width and height are larger than zero. */
    isPositive() {
        return this.max.x > this.min.x && this.max.y > this.min.y;
    }
    /** Grows every side by `amount`. */
    expand(amount) {
        return this.expand2(Vec2.splat(amount));
    }
    /** Grows the left and right sides by `amount.x`, the top and bottom by `amount.y`. */
    expand2(amount) {
        return new Rect(this.min.sub(amount), this.max.add(amount));
    }
    /** Shrinks every side by `amount`. */
    shrink(amount) {
        return this.expand(-amount);
    }
    /** Shrinks the left and right sides by `amount.x`, the top and bottom by `amount.y`. */
    shrink2(amount) {
        return this.expand2(amount.neg());
    }
    /** Moves the rectangle by `offset`. */
    translate(offset) {
        return new Rect(this.min.add(offset), this.max.add(offset));
    }
    /** Scales width and height around the center. */
    scaleFromCenter(scaleX, scaleY) {
        return Rect.fromCenterSize(this.center(), new Vec2(this.width() * scaleX, this.height() * scaleY));
    }
    /** Mixes towards `other`: `t` = 0 gives this rectangle, 1 gives `other`. */
    lerp(other, t) {
        return new Rect(this.min.lerp(other.min, t), this.max.lerp(other.max, t));
    }
    /** Rounds the edges to whole physical pixels. */
    snap(pixelsPerPoint) {
        const round = (v) => Math.round(v * pixelsPerPoint) / pixelsPerPoint;
        return new Rect(new Vec2(round(this.min.x), round(this.min.y)), new Vec2(round(this.max.x), round(this.max.y)));
    }
    /**
     * Moves the rectangle, without resizing it, so it lies inside `outer`.
     * When it is larger than `outer`, its top left corner stays inside.
     */
    clampInside(outer) {
        let dx = 0;
        let dy = 0;
        if (this.max.x > outer.max.x)
            dx = outer.max.x - this.max.x;
        if (this.min.x + dx < outer.min.x)
            dx = outer.min.x - this.min.x;
        if (this.max.y > outer.max.y)
            dy = outer.max.y - this.max.y;
        if (this.min.y + dy < outer.min.y)
            dy = outer.min.y - this.min.y;
        return this.translate(new Vec2(dx, dy));
    }
    equals(other) {
        return this.min.equals(other.min) && this.max.equals(other.max);
    }
}
/** Creates a {@link Rect} from its top left corner and its size. */
export function rect(x, y, width, height) {
    return new Rect(new Vec2(x, y), new Vec2(x + width, y + height));
}

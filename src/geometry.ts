/**
 * Points, sizes and rectangles.
 *
 * All UI code works in logical points. The painter converts to physical
 * pixels with `Context.pixelsPerPoint`.
 */

/** A point or a size in points. Immutable, so values can be shared freely. */
export class Vec2 {
  /** Horizontal component, growing to the right. */
  readonly x: number;
  /** Vertical component, growing downwards. */
  readonly y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  /** `(0, 0)`. */
  static readonly ZERO = new Vec2(0, 0);

  /** Creates a vector with both components set to `value`. */
  static splat(value: number): Vec2 {
    return new Vec2(value, value);
  }
  /** Returns the length. */
  length(): number {
    return Math.hypot(this.x, this.y);
  }
  /** Returns a vector of length 1 in the same direction, or zero for a zero vector. */
  normalized(): Vec2 {
    const l = this.length();
    return l > 1e-6 ? this.div(l) : Vec2.ZERO;
  }
  /** Returns the dot product. */
  dot(other: Vec2): number {
    return this.x * other.x + this.y * other.y;
  }
  /** Returns the smaller of each component. */
  min(other: Vec2): Vec2 {
    return new Vec2(Math.min(this.x, other.x), Math.min(this.y, other.y));
  }
  /** Returns the larger of each component. */
  max(other: Vec2): Vec2 {
    return new Vec2(Math.max(this.x, other.x), Math.max(this.y, other.y));
  }
  /** Returns the absolute value of each component. */
  abs(): Vec2 {
    return new Vec2(Math.abs(this.x), Math.abs(this.y));
  }
  /** Mixes towards `other`: `t` = 0 gives this vector, 1 gives `other`. */
  lerp(other: Vec2, t: number): Vec2 {
    return new Vec2(this.x + (other.x - this.x) * t, this.y + (other.y - this.y) * t);
  }
  add(other: Vec2): Vec2 {
    return new Vec2(this.x + other.x, this.y + other.y);
  }
  sub(other: Vec2): Vec2 {
    return new Vec2(this.x - other.x, this.y - other.y);
  }
  mul(factor: number): Vec2 {
    return new Vec2(this.x * factor, this.y * factor);
  }
  div(divisor: number): Vec2 {
    return new Vec2(this.x / divisor, this.y / divisor);
  }
  neg(): Vec2 {
    return new Vec2(-this.x, -this.y);
  }
  equals(other: Vec2): boolean {
    return this.x === other.x && this.y === other.y;
  }
}

/** Creates a {@link Vec2}. */
export function vec2(x: number, y: number): Vec2 {
  return new Vec2(x, y);
}

/** Mixes two numbers: `t` = 0 gives `a`, 1 gives `b`. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Returns 0 below `edge0`, 1 above `edge1`, and a smooth S curve between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * An axis aligned rectangle in points, from its top left corner `min` to its
 * bottom right corner `max`. Immutable.
 */
export class Rect {
  /** Top left corner. */
  readonly min: Vec2;
  /** Bottom right corner. */
  readonly max: Vec2;

  constructor(min: Vec2, max: Vec2) {
    this.min = min;
    this.max = max;
  }

  /** A rectangle larger than any window. Use it as a clip that clips nothing. */
  static readonly EVERYTHING = new Rect(new Vec2(-1e6, -1e6), new Vec2(1e6, 1e6));
  /** An inverted rectangle, the starting point for {@link Rect.union}. */
  static readonly NOTHING = new Rect(new Vec2(1e6, 1e6), new Vec2(-1e6, -1e6));

  /** Creates a rectangle from its top left corner and its size. */
  static fromMinSize(min: Vec2, size: Vec2): Rect {
    return new Rect(min, min.add(size));
  }
  /** Creates a rectangle from its center and its size. */
  static fromCenterSize(center: Vec2, size: Vec2): Rect {
    const half = size.mul(0.5);
    return new Rect(center.sub(half), center.add(half));
  }
  width(): number {
    return this.max.x - this.min.x;
  }
  height(): number {
    return this.max.y - this.min.y;
  }
  size(): Vec2 {
    return this.max.sub(this.min);
  }
  center(): Vec2 {
    return new Vec2((this.min.x + this.max.x) * 0.5, (this.min.y + this.max.y) * 0.5);
  }
  left(): number {
    return this.min.x;
  }
  right(): number {
    return this.max.x;
  }
  top(): number {
    return this.min.y;
  }
  bottom(): number {
    return this.max.y;
  }
  /** Returns `true` if `point` is inside. The right and bottom edges are outside. */
  contains(point: Vec2): boolean {
    return point.x >= this.min.x && point.x < this.max.x && point.y >= this.min.y && point.y < this.max.y;
  }
  /** Returns `true` if the two rectangles overlap. */
  intersects(other: Rect): boolean {
    return this.min.x < other.max.x && other.min.x < this.max.x &&
      this.min.y < other.max.y && other.min.y < this.max.y;
  }
  /** Returns the overlap of the two rectangles. It is empty, see {@link Rect.isPositive}, when they do not overlap. */
  intersect(other: Rect): Rect {
    return new Rect(this.min.max(other.min), this.max.min(other.max));
  }
  /** Returns the smallest rectangle that contains both. */
  union(other: Rect): Rect {
    return new Rect(this.min.min(other.min), this.max.max(other.max));
  }
  /** Returns `true` if the width and height are larger than zero. */
  isPositive(): boolean {
    return this.max.x > this.min.x && this.max.y > this.min.y;
  }
  /** Grows every side by `amount`. */
  expand(amount: number): Rect {
    return this.expand2(Vec2.splat(amount));
  }
  /** Grows the left and right sides by `amount.x`, the top and bottom by `amount.y`. */
  expand2(amount: Vec2): Rect {
    return new Rect(this.min.sub(amount), this.max.add(amount));
  }
  /** Shrinks every side by `amount`. */
  shrink(amount: number): Rect {
    return this.expand(-amount);
  }
  /** Shrinks the left and right sides by `amount.x`, the top and bottom by `amount.y`. */
  shrink2(amount: Vec2): Rect {
    return this.expand2(amount.neg());
  }
  /** Moves the rectangle by `offset`. */
  translate(offset: Vec2): Rect {
    return new Rect(this.min.add(offset), this.max.add(offset));
  }
  /** Scales width and height around the center. */
  scaleFromCenter(scaleX: number, scaleY: number): Rect {
    return Rect.fromCenterSize(this.center(), new Vec2(this.width() * scaleX, this.height() * scaleY));
  }
  /** Mixes towards `other`: `t` = 0 gives this rectangle, 1 gives `other`. */
  lerp(other: Rect, t: number): Rect {
    return new Rect(this.min.lerp(other.min, t), this.max.lerp(other.max, t));
  }
  /** Rounds the edges to whole physical pixels. */
  snap(pixelsPerPoint: number): Rect {
    const round = (v: number) => Math.round(v * pixelsPerPoint) / pixelsPerPoint;
    return new Rect(new Vec2(round(this.min.x), round(this.min.y)), new Vec2(round(this.max.x), round(this.max.y)));
  }
  /**
   * Moves the rectangle, without resizing it, so it lies inside `outer`.
   * When it is larger than `outer`, its top left corner stays inside.
   */
  clampInside(outer: Rect): Rect {
    let dx = 0;
    let dy = 0;
    if (this.max.x > outer.max.x) dx = outer.max.x - this.max.x;
    if (this.min.x + dx < outer.min.x) dx = outer.min.x - this.min.x;
    if (this.max.y > outer.max.y) dy = outer.max.y - this.max.y;
    if (this.min.y + dy < outer.min.y) dy = outer.min.y - this.min.y;
    return this.translate(new Vec2(dx, dy));
  }
  equals(other: Rect): boolean {
    return this.min.equals(other.min) && this.max.equals(other.max);
  }
}

/** Creates a {@link Rect} from its top left corner and its size. */
export function rect(x: number, y: number, width: number, height: number): Rect {
  return new Rect(new Vec2(x, y), new Vec2(x + width, y + height));
}

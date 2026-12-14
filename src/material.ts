/**
 * The glass material: corner shapes, material parameters and presets, and
 * glass elements ready to paint.
 */
import { Color } from './color.ts';
import { lerp, Rect, Vec2, vec2 } from './geometry.ts';

/**
 * The shape of a rectangle's corners.
 *
 * Rounded corners are continuous: the curvature ramps up instead of jumping
 * where the straight edge ends, as on Apple platforms. A plain number is a
 * {@link Corner.radius}.
 */
export type Corner =
  | number
  /** Continuous corners that look like a circular corner of this radius. */
  | { readonly kind: 'radius'; readonly radius: number }
  /** Fully rounded ends, slightly squared off the way iOS draws them. */
  | { readonly kind: 'capsule' }
  /**
   * A capsule of size `base` stretched to the size of the rectangle, each
   * axis on its own. `power` above 2 squares the shoulders off.
   */
  | { readonly kind: 'stretched'; readonly base: Vec2; readonly power: number }
  /** Circular corners of this radius, without the continuous curve. */
  | { readonly kind: 'circular'; readonly radius: number };

export const Corner = {
  /** Continuous corners that look like a circular corner of `radius`. */
  radius: (radius: number): Corner => ({ kind: 'radius', radius }),
  /** Fully rounded ends. */
  CAPSULE: { kind: 'capsule' } as Corner,
  /** A capsule of size `base` stretched to the rectangle. 2 is a circle; above squares the shoulders off. */
  stretched: (base: Vec2, power: number): Corner => ({ kind: 'stretched', base, power }),
  /** Circular corners of `radius`, without the continuous curve. */
  circular: (radius: number): Corner => ({ kind: 'circular', radius }),

  /**
   * Returns the corner radii and the exponent of the corner curve for a
   * rectangle of `size`.
   */
  resolve(corner: Corner, size: Vec2): [Vec2, number] {
    const half = Vec2.splat(Math.min(size.x, size.y) * 0.5);
    const c = typeof corner === 'number' ? { kind: 'radius' as const, radius: corner } : corner;
    switch (c.kind) {
      case 'capsule': {
        // Extend the curve along the long side for a smooth transition.
        const r = half.mul(1.16).min(size.mul(0.5));
        // Nearly square shapes stay circles.
        const ratio = Math.max(size.x, size.y) / Math.max(Math.min(size.x, size.y), 0.1) - 1;
        const k = Math.min(Math.max(ratio, 0), 0.3) / 0.3;
        return [half.lerp(r, k), lerp(2, 2.18, k)];
      }
      case 'stretched': {
        const [r] = Corner.resolve(Corner.CAPSULE, c.base);
        return [vec2((r.x * size.x) / Math.max(c.base.x, 0.1), (r.y * size.y) / Math.max(c.base.y, 0.1)), c.power];
      }
      case 'radius': {
        // A superellipse of extent 1.35r and exponent 2.83 touches a circle
        // of radius r on the diagonal.
        const r = c.radius;
        const want = r * 1.35;
        const room = Math.max(half.x - r, 0) / Math.max(want - r, 0.01);
        const k = Math.min(Math.max(room, 0), 1);
        return [Vec2.splat(Math.max(lerp(Math.min(r, half.x), want, k), 0.01)), lerp(2, 2.83, k)];
      }
      case 'circular':
        return [Vec2.splat(Math.min(c.radius, half.x)), 2];
    }
  },
};

/** A range of brightness, as `[darkest, brightest]`. */
export type Range = readonly [number, number];

/**
 * The optical parameters of glass. Lengths are in points.
 *
 * The surface is flat in the middle and curves down near its outline.
 * Light passing through the curved part bends towards the middle, so the
 * edge shows the backdrop from further inside. Start from a preset such as
 * {@link Material.REGULAR} and change what you need with a spread.
 */
export interface Material {
  /** How far the curved edge bends the backdrop towards the middle. */
  readonly refraction: number;
  /** Width of the curved edge, measured inwards from the outline. */
  readonly depth: number;
  /** Bend in the opposite direction, in a thin ring right at the outline. */
  readonly outerRefraction: number;
  /** Width of the outer ring. */
  readonly outerDepth: number;
  /** Outward bend in a wide zone further in, like the raised shoulder of a drop of liquid. */
  readonly pinch: number;
  /** Width of the pinch zone. */
  readonly pinchWidth: number;
  /** 0 bends equally in all directions. At 1 the main bend works only sideways and the pinch only up and down. */
  readonly sideways: number;
  /** Separation of colors at the edge, as a fraction of the bend. */
  readonly dispersion: number;
  /**
   * 0 separates colors evenly around the outline. At 1 only the corners do,
   * with the order of the colors alternating from corner to corner.
   */
  readonly cornerDispersion: number;
  /** Blur radius of the backdrop. */
  readonly blur: number;
  /** Magnification of the backdrop. 1 shows it at its real size. */
  readonly magnify: number;
  /** Range the backdrop brightness is mapped to on light glass. */
  readonly lightRange: Range;
  /** Range the backdrop brightness is mapped to on dark glass. */
  readonly darkRange: Range;
  /** Color saturation of the backdrop. 1 keeps it unchanged. */
  readonly saturation: number;
  /** Strength of the bright edge that catches the light. */
  readonly rim: number;
  /** Width of the bright edge. */
  readonly rimWidth: number;
  /** Part of the bright edge that shows all around, whatever the light direction. */
  readonly rimBase: number;
  /** Strength of the thin dark line just inside the outline. */
  readonly darkEdge: number;
  /** Light from the surroundings that spills onto the edge. */
  readonly lightSpill: number;
  /** Glow on the side facing away from the light. */
  readonly innerGlow: number;
  /** Shade on the side facing the light. */
  readonly innerShadow: number;
  /** Opacity of the drop shadow. */
  readonly shadow: number;
  /** Blur radius of the drop shadow. */
  readonly shadowRadius: number;
  /** Downward offset of the drop shadow. */
  readonly shadowY: number;
  /** How much of the color of the light passing through the shadow carries, from 0 (gray) to 1. */
  readonly shadowTint: number;
  /** Colored glass. The alpha is the strength of the color. */
  readonly tint: Color | null;
  /** How much the tint follows the brightness of the backdrop. 0 is a flat fill. */
  readonly tintFollow: number;
  /**
   * How much the theme's glass tint and reduced transparency change this
   * material, from 0 to 1. Use 0 for glass that must stay clear, such as a
   * lens above its own label.
   */
  readonly glassTintResponse: number;
  /**
   * How liquid the glass feels in motion, from 0 (rigid) to 1. Liquid glass
   * stretches more as it speeds up and slows down, and wobbles longer before
   * it settles. 0.5 is the default of every preset.
   */
  readonly liquidity: number;
}

// Frozen so a preset shared by every widget cannot be changed by one of them.
const preset = (material: Material): Material => Object.freeze(material);

/** Controls and bars. Readable over any content. */
const REGULAR = preset({
  refraction: 17,
  depth: 13,
  outerRefraction: 3,
  outerDepth: 4,
  pinch: 0,
  pinchWidth: 20,
  sideways: 0,
  dispersion: 0.1,
  cornerDispersion: 0,
  blur: 4.2,
  magnify: 1,
  lightRange: [0.62, 1],
  darkRange: [0.06, 0.52],
  saturation: 1.45,
  rim: 0.75,
  rimWidth: 0.8,
  rimBase: 0.34,
  darkEdge: 0.22,
  lightSpill: 0.18,
  innerGlow: 0.16,
  innerShadow: 0.05,
  shadow: 0.16,
  shadowRadius: 16,
  shadowY: 6,
  shadowTint: 0.35,
  tint: null,
  tintFollow: 1,
  glassTintResponse: 1,
  liquidity: 0.5,
});

/** Clear glass that stays transparent, for controls over photos and video. */
const CLEAR = preset({
  ...REGULAR,
  refraction: 24,
  depth: 18,
  outerRefraction: 4,
  outerDepth: 4,
  dispersion: 0.2,
  blur: 0.5,
  lightRange: [0.1, 1],
  darkRange: [0.04, 0.92],
  saturation: 1.25,
  rim: 0.85,
  innerGlow: 0.12,
  innerShadow: 0.07,
});

/** Menus, sheets, windows and panels: thicker, with a deeper shadow and softer light. */
const THICK = preset({
  ...REGULAR,
  refraction: 34,
  depth: 26,
  outerRefraction: 4,
  outerDepth: 5,
  dispersion: 0.1,
  blur: 11,
  lightRange: [0.68, 1],
  darkRange: [0.09, 0.44],
  saturation: 1.6,
  shadow: 0.26,
  shadowRadius: 34,
  shadowY: 14,
  lightSpill: 0.26,
  innerGlow: 0.1,
});

/** The lens a slider, switch or segment thumb turns into while it is held. */
const LENS = preset({
  ...REGULAR,
  refraction: 20,
  depth: 9.4,
  outerRefraction: 6,
  outerDepth: 1.6,
  dispersion: 0.17,
  blur: 0,
  lightRange: [0.15, 1],
  darkRange: [0.06, 1],
  saturation: 1.06,
  // Softer edge than rust-glass's (rim 1, width 0.75, dark edge 0.92, glow 0.2),
  // whose lens drew a saturated outline and a near-solid white line on its far side.
  rim: 0.6,
  rimWidth: 1.1,
  rimBase: 0.06,
  darkEdge: 0.4,
  lightSpill: 0,
  innerGlow: 0.1,
  innerShadow: 0.09,
  shadow: 0.17,
  shadowRadius: 9,
  shadowY: 5,
  shadowTint: 0.95,
  glassTintResponse: 0,
});

/**
 * The selection of a tab bar while it is held: a clear blob that stands out
 * from the bar. A thin rim shows the bar from further inside, and the wide
 * zone behind it pulls the edge of the bar inwards.
 */
const BLOB = preset({
  ...LENS,
  refraction: 24,
  depth: 8,
  outerRefraction: 0,
  outerDepth: 2,
  pinch: 6,
  pinchWidth: 26,
  dispersion: 1.2,
  cornerDispersion: 0.3,
  lightRange: [0, 1],
  darkRange: [0, 1],
  saturation: 1.05,
  rim: 0.55,
  rimWidth: 0.6,
  rimBase: 0.12,
  darkEdge: 0,
  innerGlow: 0.05,
  innerShadow: 0,
  shadow: 0.13,
  shadowRadius: 11,
  shadowY: 5,
  shadowTint: 0.2,
});

/** Bends the tab labels under {@link Material.BLOB}: near its outline they smear inwards. */
const BLOB_LABELS = preset({
  ...BLOB,
  refraction: 23,
  depth: 16,
  outerRefraction: 0,
  pinch: 0,
  sideways: 0.5,
  dispersion: 0.18,
  cornerDispersion: 0,
  saturation: 1,
  innerGlow: 0,
  shadow: 0,
});

export const Material = {
  REGULAR,
  CLEAR,
  THICK,
  LENS,
  BLOB,
  BLOB_LABELS,

  /** Glass that only blurs: no bend, edge, light, shadow or tint. */
  blur(radius: number): Material {
    return {
      ...REGULAR,
      refraction: 0,
      depth: 0.1,
      outerRefraction: 0,
      outerDepth: 0.1,
      pinch: 0,
      dispersion: 0,
      cornerDispersion: 0,
      blur: radius,
      magnify: 1,
      lightRange: [0, 1],
      darkRange: [0, 1],
      saturation: 1,
      rim: 0,
      rimBase: 0,
      darkEdge: 0,
      lightSpill: 0,
      innerGlow: 0,
      innerShadow: 0,
      shadow: 0,
      shadowRadius: 0,
      shadowY: 0,
      shadowTint: 0,
      tint: null,
      glassTintResponse: 0,
    };
  },

  /** Returns the material colored with `color`. Its alpha is the strength. */
  tinted(material: Material, color: Color): Material {
    return { ...material, tint: color };
  },

  /** Returns a material that looks the same on an element `k` times as large. */
  scaled(m: Material, k: number): Material {
    return {
      ...m,
      refraction: m.refraction * k,
      depth: m.depth * k,
      outerRefraction: m.outerRefraction * k,
      outerDepth: m.outerDepth * k,
      pinch: m.pinch * k,
      pinchWidth: m.pinchWidth * k,
      rimWidth: m.rimWidth * Math.sqrt(Math.max(k, 1)),
      shadowRadius: m.shadowRadius * k,
      shadowY: m.shadowY * k,
    };
  },

  /**
   * Mixes towards `other`: `t` = 0 gives `a`, 1 gives `b`. Used when one
   * kind of glass turns into another.
   */
  lerp(a: Material, b: Material, t: number): Material {
    const l = (x: number, y: number) => lerp(x, y, t);
    const l2 = (x: Range, y: Range): Range => [l(x[0], y[0]), l(x[1], y[1])];
    let tint: Color | null;
    if (a.tint && b.tint) tint = a.tint.lerp(b.tint, t);
    else if (a.tint) tint = a.tint.fade(1 - t);
    else if (b.tint) tint = b.tint.fade(t);
    else tint = null;
    return {
      refraction: l(a.refraction, b.refraction),
      depth: l(a.depth, b.depth),
      outerRefraction: l(a.outerRefraction, b.outerRefraction),
      outerDepth: l(a.outerDepth, b.outerDepth),
      pinch: l(a.pinch, b.pinch),
      pinchWidth: l(a.pinchWidth, b.pinchWidth),
      sideways: l(a.sideways, b.sideways),
      dispersion: l(a.dispersion, b.dispersion),
      cornerDispersion: l(a.cornerDispersion, b.cornerDispersion),
      blur: l(a.blur, b.blur),
      magnify: l(a.magnify, b.magnify),
      lightRange: l2(a.lightRange, b.lightRange),
      darkRange: l2(a.darkRange, b.darkRange),
      saturation: l(a.saturation, b.saturation),
      rim: l(a.rim, b.rim),
      rimWidth: l(a.rimWidth, b.rimWidth),
      rimBase: l(a.rimBase, b.rimBase),
      darkEdge: l(a.darkEdge, b.darkEdge),
      lightSpill: l(a.lightSpill, b.lightSpill),
      innerGlow: l(a.innerGlow, b.innerGlow),
      innerShadow: l(a.innerShadow, b.innerShadow),
      shadow: l(a.shadow, b.shadow),
      shadowRadius: l(a.shadowRadius, b.shadowRadius),
      shadowY: l(a.shadowY, b.shadowY),
      shadowTint: l(a.shadowTint, b.shadowTint),
      tint,
      tintFollow: l(a.tintFollow, b.tintFollow),
      glassTintResponse: l(a.glassTintResponse, b.glassTintResponse),
      liquidity: l(a.liquidity, b.liquidity),
    };
  },
};

/** One shape of a glass element. Shapes of one element that come close fuse like drops of liquid. */
export interface GlassShape {
  /** Where the shape is. */
  readonly rect: Rect;
  /** Its corners. */
  readonly corner: Corner;
  /** A color for this shape only, instead of the material tint. */
  readonly tint: Color | null;
}

/** Creates a {@link GlassShape}. */
export function glassShape(rect: Rect, corner: Corner, tint: Color | null = null): GlassShape {
  return { rect, corner, tint };
}

/**
 * A glass element ready to paint. Its setters return the element, so they
 * chain like rust-glass's builders.
 */
export class Glass {
  /** The shapes of the element. Usually one. */
  shapes: GlassShape[];
  /** The material. */
  material: Material;
  /** Distance in points at which neighbouring shapes start to merge. */
  fuse = 12;
  /**
   * How formed the element is, from 0 (absent) to 1. It scales the optics,
   * not just the opacity, so glass appears by thickening.
   */
  presence = 1;
  /** 0 uses the light range of the material, 1 the dark range. */
  darkness = 0;
  /** Extra shadow over busy content. */
  shadowBoost = 0;
  /** Even brightening, used as press feedback. */
  brightness = 0;
  /** Extra rotation of the highlights, in radians. */
  lightBend = 0;
  /**
   * Light under a finger or pointer that presses the glass: where it touches,
   * in points, and how strong the light is, from 0 to 1.
   */
  glowAt: { readonly position: Vec2; readonly strength: number } | null = null;
  /** @internal Measure the backdrop for this slot. */
  statKey: number | null = null;

  constructor(shapes: GlassShape[], material: Material) {
    this.shapes = shapes;
    this.material = material;
  }

  /** Creates an element of one shape. */
  static of(rect: Rect, corner: Corner, material: Material): Glass {
    return new Glass([glassShape(rect, corner)], material);
  }
  /** Creates an element of several shapes that fuse where they come close. */
  static group(shapes: GlassShape[], material: Material): Glass {
    return new Glass(shapes, material);
  }

  /** Sets {@link Glass.presence}. */
  withPresence(presence: number): this {
    this.presence = Math.min(Math.max(presence, 0), 1);
    return this;
  }
  /** Sets {@link Glass.glowAt}: light at `position` with `strength` from 0 to 1. */
  glow(position: Vec2, strength: number): this {
    this.glowAt = strength > 0.001 ? { position, strength: Math.min(strength, 1) } : null;
    return this;
  }
  /** Sets {@link Glass.fuse}. */
  withFuse(distance: number): this {
    this.fuse = distance;
    return this;
  }
  /** Sets {@link Glass.darkness}. */
  withDarkness(darkness: number): this {
    this.darkness = Math.min(Math.max(darkness, 0), 1);
    return this;
  }
  /** Returns the rectangle around all shapes. */
  bounds(): Rect {
    return this.shapes.reduce((all, shape) => all.union(shape.rect), Rect.NOTHING);
  }
}

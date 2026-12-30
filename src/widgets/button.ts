/**
 * Button, ported from rust-glass's widgets/button.rs: a label, an icon, or both. Over content it is glass that swells under the pointer and lights up where it is
 * pressed. On a glass surface it is a fill, as glass on glass muddies both.
 *
 * Pass it pointer and key input, call {@link Button.frame} once per frame with its rectangle, and
 * draw what it returns. Given an {@link Adapter}, a glass button turns dark with light labels
 * over dark content.
 */
import { backdropSurface, newKey, type Adapter } from '../adapt.ts';
import { Color } from '../color.ts';
import type { Icon } from '../icon.ts';
import { Rect, vec2, type Vec2 } from '../geometry.ts';
import { Corner, Glass, type Material } from '../material.ts';
import type { Surface, Theme } from '../theme.ts';
import { applyPress, Press } from './press.ts';
import type { MeasureLabel } from './segmented.ts';

/**
 * - `glass`: regular glass, or a fill on glass.
 * - `prominent`: filled with the accent color.
 * - `clear`: clear glass, for controls over photos and video.
 * - `tinted`: filled with {@link ButtonOptions.tint}.
 * - `plain`: an accent label that only shows a fill while hovered or pressed.
 */
export type ButtonKind = 'glass' | 'prominent' | 'clear' | 'tinted' | 'plain';
export type ButtonSize = 'small' | 'regular' | 'large';

export interface ButtonOptions {
  kind?: ButtonKind;
  /** Drawn before the label, or alone when the label is empty. */
  icon?: Icon;
  size?: ButtonSize;
  /** Fill of a `tinted` button. */
  tint?: Color;
  corner?: Corner;
  minWidth?: number;
  /** Shows the accent fill of a selected choice. */
  selected?: boolean;
}

/** What to draw for a button this frame, in order: fills, glass, label. */
export interface ButtonFrame {
  /** Where the surface is drawn, swollen and stretched while pressed. */
  readonly rect: Rect;
  readonly corner: Corner;
  /** Fills of {@link ButtonFrame.rect}, drawn first. */
  readonly fills: readonly Color[];
  /** The glass over content, or `null` on a glass surface and for `plain`. */
  readonly glass: Glass | null;
  readonly labelColor: Color;
  /** The label is scaled by this about the center of {@link ButtonFrame.rect}. */
  readonly labelScale: number;
  readonly fontSize: number;
  readonly icon: Icon | null;
  /** Size of the icon at rest; it grows by {@link ButtonFrame.labelScale} too. */
  readonly iconSize: number;
  /** Still animating: draw another frame. */
  readonly moving: boolean;
}

export class Button {
  label: string;
  icon: Icon | null;
  kind: ButtonKind;
  readonly size: ButtonSize;
  tint: Color | null;
  readonly corner: Corner;
  readonly minWidth: number;
  selected: boolean;
  private readonly effect = new Press();
  // Keeps the button's backdrop measurement from frame to frame.
  private readonly key = newKey();
  private rect = Rect.NOTHING;

  constructor(label: string, options: ButtonOptions = {}) {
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
  metrics(theme: Theme): { height: number; font: number; icon: number; pad: number } {
    const h = theme.controlHeight;
    if (this.size === 'small') return { height: h * 0.8, font: 12, icon: 14, pad: 11 };
    if (this.size === 'large') return { height: h * 1.36, font: 16, icon: 21, pad: 22 };
    return { height: h, font: 14, icon: 17, pad: 15 };
  }

  /** Natural size: icon and label with padding on each side, or a circle for an icon alone. */
  measure(theme: Theme, measure: MeasureLabel): Vec2 {
    const m = this.metrics(theme);
    if (!this.label) return vec2(m.height, m.height);
    const content = measure(this.label, m.font) + (this.icon ? m.icon + ICON_GAP : 0);
    return vec2(Math.max(content + m.pad * 2, this.minWidth), m.height);
  }

  /** The pointer went down at `p`. Hit testing is up to the caller. */
  press(p: Vec2) {
    this.effect.down(p);
  }

  /** The pointer moved to `p`, held or not, so the button can show hover. */
  pointer(p: Vec2, inside = this.rect.contains(p)) {
    this.effect.move(p, inside);
  }

  /** The pointer went up at `p`. Returns `true` for a click: released over the button. */
  release(p: Vec2): boolean {
    if (!this.effect.isHeld()) return false;
    this.effect.up();
    this.effect.move(p, this.rect.contains(p));
    return this.rect.contains(p);
  }

  isHeld() {
    return this.effect.isHeld();
  }

  /** @internal Shared by the renderer and native fallback. */
  fill(theme: Theme): Color | null {
    if (this.kind === 'tinted') return this.tint ?? theme.accent;
    return this.kind === 'prominent' || this.selected ? theme.accent : null;
  }

  frame(rect: Rect, theme: Theme, surface: Surface, dt: number, adapter: Adapter | null = null, enabled = true): ButtonFrame {
    this.rect = rect;
    const gel = this.effect.frame(rect, theme, dt, enabled ? 1 : 0);
    const accent = theme.accent;
    const fill = this.fill(theme);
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
    if (fill) material = tinted(material, fill);
    const g = Glass.of(gel.rect, this.corner, material);
    const a = adapter?.prepare(this.key, g, true) ?? { darkness: 0, shadowBoost: 0 };
    applyPress(gel, g);
    return { ...base, fills: [], glass: g, labelColor: fill ? Color.WHITE : backdropSurface(a).textColor() };
  }
}

export const ICON_GAP = 7;

/**
 * Where the icon and label of `f` go: side by side, centered on the swollen surface, the gap
 * growing with them. `labelWidth` is the label's width at rest, 0 for none.
 */
export function buttonContent(f: ButtonFrame, labelWidth: number): { iconCenter: Vec2; labelCenter: Vec2 } {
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
export function tinted(m: Material, color: Color): Material {
  return { ...m, tint: color.alpha(0.86), innerGlow: 0.15, rim: 0.8, shadowTint: 0.7 };
}

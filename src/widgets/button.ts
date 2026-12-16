/**
 * Button, ported from rust-glass's widgets/button.rs, for now with text labels only: icons are
 * not ported. Over content it is glass that swells under the pointer and lights up where it is
 * pressed. On a glass surface it is a fill, as glass on glass muddies both.
 *
 * Pass it pointer and key input, call {@link Button.frame} once per frame with its rectangle, and
 * draw what it returns. Given an {@link Adapter}, a glass button turns dark with light labels
 * over dark content.
 */
import { backdropSurface, newKey, type Adapter } from '../adapt.ts';
import { Color } from '../color.ts';
import { Rect, vec2, type Vec2 } from '../geometry.ts';
import { Corner, Glass, type Material } from '../material.ts';
import type { Surface, Theme } from '../theme.ts';
import { applyPress, Press } from './press.ts';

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
  /** Still animating: draw another frame. */
  readonly moving: boolean;
}

/** Gives the width of `label` at `size` points, semibold. */
export type MeasureLabel = (label: string, size: number) => number;

export class Button {
  label: string;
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
    this.kind = options.kind ?? 'glass';
    this.size = options.size ?? 'regular';
    this.tint = options.tint ?? null;
    this.corner = options.corner ?? Corner.CAPSULE;
    this.minWidth = options.minWidth ?? 0;
    this.selected = options.selected ?? false;
  }

  /** Height, label size and side padding, in points. */
  metrics(theme: Theme): { height: number; font: number; pad: number } {
    const h = theme.controlHeight;
    if (this.size === 'small') return { height: h * 0.8, font: 12, pad: 11 };
    if (this.size === 'large') return { height: h * 1.36, font: 16, pad: 22 };
    return { height: h, font: 14, pad: 15 };
  }

  /** Natural size: the label with padding on each side. */
  measure(theme: Theme, measure: MeasureLabel): Vec2 {
    const m = this.metrics(theme);
    return vec2(Math.max(measure(this.label, m.font) + m.pad * 2, this.minWidth), m.height);
  }

  /** The pointer went down at `p`. Hit testing is up to the caller. */
  press(p: Vec2) {
    this.effect.down(p);
  }

  /** The pointer moved to `p`, held or not, so the button can show hover. */
  pointer(p: Vec2) {
    this.effect.move(p, this.rect.contains(p));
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

  frame(rect: Rect, theme: Theme, surface: Surface, dt: number, adapter: Adapter | null = null, enabled = true): ButtonFrame {
    this.rect = rect;
    const gel = this.effect.frame(rect, theme, dt, enabled ? 1 : 0);
    const accent = theme.accent;
    const fill = this.kind === 'prominent' ? accent
      : this.kind === 'tinted' ? this.tint ?? accent
      : this.selected ? accent : null;
    const m = this.metrics(theme);
    const base = { rect: gel.rect, corner: this.corner, labelScale: gel.scale, fontSize: m.font, moving: gel.moving };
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

/** `m` filled with `color`, for prominent and tinted buttons. */
export function tinted(m: Material, color: Color): Material {
  return { ...m, tint: color.alpha(0.86), innerGlow: 0.15, rim: 0.8, shadowTint: 0.7 };
}

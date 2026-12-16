/**
 * Text for the shape shader. rust-glass lays out and rasterizes glyphs itself; here the browser
 * does both, a label at a time, through the 2D canvas. These types are shared by the paint list,
 * which runs anywhere, and the atlas, which needs a browser.
 */

import type { Icon } from '../icon.ts';

export interface TextStyle {
  /** Font size in points. */
  readonly size: number;
  /** CSS font weight. The default is 400. */
  readonly weight?: number;
  /** CSS font family. The default is the system font. */
  readonly family?: string;
}

/** A measured label, in points. Its origin is the top left of its line box. */
export interface TextLayout {
  readonly text: string;
  readonly style: TextStyle;
  readonly width: number;
  readonly height: number;
  /** From the top of the line box to the baseline. */
  readonly ascent: number;
}

/** Where a label rasterized at one pixel size sits in the atlas. */
export interface AtlasEntry {
  /** Texture coordinates of the quad, from 0 to 1. */
  readonly uv: readonly [number, number, number, number];
  /** Size of the quad in pixels. */
  readonly size: readonly [number, number];
  /** From the left end of the baseline to the quad's top left, in pixels. */
  readonly offset: readonly [number, number];
}

/** Measures labels and hands out their place in the atlas. */
export interface GlyphSource {
  layout(text: string, style: TextStyle): TextLayout;
  /**
   * The label rasterized with its font at `px` pixels, or `null` while the atlas is full. The
   * browser smooths dark text on light differently from light text on dark, so `dark` picks the
   * raster that matches how the label is shown.
   */
  entry(layout: TextLayout, px: number, dark: boolean): AtlasEntry | null;
  /** `icon` rasterized `px` pixels square, or `null` while the atlas is full. */
  icon(icon: Icon, px: number): AtlasEntry | null;
}

/** The CSS font of `style` at `size` pixels. */
export function cssFont(style: TextStyle, size: number): string {
  return `${style.weight ?? 400} ${size}px ${style.family ?? 'system-ui, sans-serif'}`;
}

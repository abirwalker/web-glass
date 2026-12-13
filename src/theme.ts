/** Appearance and accessibility settings shared by every widget. */
import { Color } from './color.ts';
import { Material } from './material.ts';

/** The default of {@link Theme.glassTint}, between clear and tinted. */
export const DEFAULT_GLASS_TINT = 0.35;

/** Appearance and accessibility settings. Change them through `Context.theme` at any time. */
export class Theme {
  /**
   * Dark appearance for content. Small glass elements still switch between
   * light and dark on their own, depending on what is behind them.
   */
  dark = false;
  /** Color of prominent buttons, selections and focus rings. */
  accent: Color = Color.BLUE;
  /**
   * How tinted glass is, from 0 (clearest) to 1 (fully tinted). This is the
   * system wide transparency setting of iOS 27. The material presets are
   * tuned for {@link DEFAULT_GLASS_TINT}.
   */
  glassTint = DEFAULT_GLASS_TINT;
  /** Lets small glass elements switch between light and dark with what is behind them. */
  adaptive = true;
  /** Makes glass nearly opaque. */
  reduceTransparency = false;
  /** Replaces bouncy springs with short, calm ones and turns off stretching. */
  reduceMotion = false;
  /** Strengthens outlines and edges. */
  increaseContrast = false;

  /** Material of controls and bars. */
  regular: Material = Material.REGULAR;
  /** Material of clear buttons over media. */
  clear: Material = Material.CLEAR;
  /** Material of menus, sheets, windows and panels. */
  thick: Material = Material.THICK;
  /** Material of a lifted slider, switch or segment thumb. */
  lens: Material = Material.LENS;
  /** Material of the lifted tab bar selection. */
  blob: Material = Material.BLOB;
  /** Material that bends the tab labels under the lifted selection. */
  blobLabels: Material = Material.BLOB_LABELS;

  /** Height of buttons and fields, in points. */
  controlHeight = 36;
  /** Default gap between widgets, in points. */
  spacing = 10;
  /** Font size of body text. */
  bodySize = 14;
  /** Font size of captions. */
  captionSize = 12;
  /** Font size of headings. */
  titleSize = 24;

  /** @internal How far the tint setting is past the default, from 0 to 1. */
  tintAboveDefault(): number {
    if (this.reduceTransparency) return 1;
    return Math.min(Math.max((this.glassTint - DEFAULT_GLASS_TINT) / (1 - DEFAULT_GLASS_TINT), 0), 1);
  }
  /** @internal How milky the lifted tab bar selection is, from 0 to 1. */
  tabBlobVeil(): number {
    return this.reduceTransparency ? 1 : Math.min(Math.max(this.glassTint, 0), 1) * 0.75;
  }
  /** Returns the color of text on the window background. */
  textColor(): Color {
    return this.dark ? Color.gray(0.97) : Color.gray(0.04);
  }
  /** Returns the window background color. */
  backgroundColor(): Color {
    return this.dark ? Color.gray(0.07) : Color.gray(0.95);
  }
}

/**
 * What a widget is drawn on. It decides the colors of labels and fills.
 *
 * Read it from `Ui.surface` when you draw your own widget, so it looks right
 * on content and on glass.
 */
export class Surface {
  /** Directly on app content, which has the dark appearance or not. */
  static content(dark: boolean): Surface {
    return new Surface(false, dark ? 1 : 0);
  }
  /** On a glass element, from 0 (light) to 1 (dark). */
  static glass(dark: number): Surface {
    return new Surface(true, dark);
  }

  /** Returns `true` on glass. */
  readonly isGlass: boolean;
  private readonly dark: number;

  private constructor(isGlass: boolean, dark: number) {
    this.isGlass = isGlass;
    this.dark = dark;
  }

  /** Returns how dark the surface is, from 0 (light) to 1 (dark). */
  darkness(): number {
    return this.dark;
  }
  /** Returns the color of primary text. */
  textColor(): Color {
    return Color.gray(0.04).lerp(Color.gray(0.99), this.dark);
  }
  /** Returns the color of less important text. */
  secondaryColor(): Color {
    return Color.black(0.52).lerp(Color.white(0.62), this.dark);
  }
  /** Returns the color of hints and disabled text. */
  tertiaryColor(): Color {
    return Color.black(0.3).lerp(Color.white(0.36), this.dark);
  }
  /** Returns the fill of tracks, wells and hovered rows. */
  fillColor(): Color {
    return Color.black(0.085).lerp(Color.white(0.13), this.dark);
  }
  /** Returns a stronger fill, for selections and switches that are off. */
  strongFillColor(): Color {
    return Color.black(0.15).lerp(Color.white(0.22), this.dark);
  }
  /** Returns the color of separator lines. */
  separatorColor(): Color {
    return Color.black(0.1).lerp(Color.white(0.14), this.dark);
  }
  /** Returns the color of a thumb at rest. */
  thumbColor(): Color {
    return Color.WHITE.lerp(Color.gray(0.96), this.dark);
  }
  equals(other: Surface): boolean {
    return this.isGlass === other.isGlass && this.dark === other.dark;
  }
}

import { Material } from './material.ts';
import { DEFAULT_GLASS_TINT } from './theme.ts';

/** Transparency/blur preset for dark glass HTML themes and GPU surfaces. */
export type GlassStyle = 'clear' | 'regular' | 'frosted';

/** WebGL2/WebGPU `glassTint` values corresponding to each {@link GlassStyle}. */
export const GLASS_STYLE_TINT: Readonly<Record<GlassStyle, number>> = Object.freeze({
  clear: 0,
  regular: DEFAULT_GLASS_TINT,
  frosted: 0.85,
});

/** CSS declarations for a dark HTML control group (default `regular` style). Apply to a scoped selector. */
export const darkGlassTheme = `
  --wg-panel: rgb(22 20 32 / 48%);
  --wg-panel-filter: saturate(${Material.THICK.saturation}) blur(${Material.THICK.blur}px) brightness(.72);
  --wg-panel-shadow: inset 0 1px 1px #ffffff38, inset 0 -1px 2px #ffffff26,
    0 ${Material.THICK.shadowY}px ${Material.THICK.shadowRadius}px rgb(0 0 0 / ${Material.THICK.shadow});
  --wg-scrim: rgb(0 0 0 / 26%);
  --wg-control: linear-gradient(180deg, #ffffff2b, #ffffff16);
  --wg-control-filter: saturate(${Material.REGULAR.saturation}) blur(${Material.REGULAR.blur}px);
  --wg-control-shadow: inset 0 1px 1px #ffffff4a, inset 0 -1px 1px #ffffff24,
    inset 0 0 0 1px #ffffff16, 0 ${Material.REGULAR.shadowY}px ${Material.REGULAR.shadowRadius}px rgb(0 0 0 / ${Material.REGULAR.shadow});
  --wg-rim: inset 0 1px 1px #ffffff38, inset 0 0 0 1px #ffffff1a;
  --wg-track: rgb(255 255 255 / 18%);
  --wg-field: rgb(0 0 0 / 22%);
  --wg-field-shadow: inset 0 1px 2px #0002, inset 0 -1px 1px #ffffff1c;
  --wg-hover: rgb(255 255 255 / 14%);
  --wg-pressed: rgb(255 255 255 / 22%);
  --wg-accent: #fafafa;
  --wg-on-accent: #141416;
  --wg-danger: rgb(255 69 58 / 20%);
  --wg-danger-hover: rgb(255 69 58 / 32%);
  --wg-danger-text: #ff8a82;
  --wg-danger-tint: rgb(255 69 58 / 14%);
  --wg-danger-shadow: inset 0 1px 1px rgb(255 210 206 / 22%), inset 0 -1px 1px rgb(255 150 144 / 12%), inset 0 0 0 1px rgb(255 110 102 / 24%);
  --wg-thumb-shadow: inset 0 1px 1px #ffffff99, inset 0 -1px 1px #ffffff85,
    inset 0 0 1px #0005, inset 0 -3px 6px -2px #ffffff33, 0 2px 5px #0003;
`;

/** CSS variable overrides for each {@link GlassStyle} preset on top of {@link darkGlassTheme}. */
export const darkGlassStyleThemes: Readonly<Record<GlassStyle, string>> = Object.freeze({
  clear: `
  --wg-panel: rgb(18 18 28 / 26%);
  --wg-panel-filter: saturate(1.35) blur(4px) brightness(.84);
  --wg-panel-shadow: inset 0 1px 1px #ffffff52, inset 0 -1px 2px #ffffff30,
    0 ${Material.THICK.shadowY}px ${Material.THICK.shadowRadius}px rgb(0 0 0 / ${Material.THICK.shadow});
  --wg-control: linear-gradient(180deg, #ffffff22, #ffffff0e);
  --wg-control-filter: saturate(${Material.CLEAR.saturation}) blur(1.5px);
`,
  regular: '',
  frosted: `
  --wg-panel: rgb(24 22 34 / 68%);
  --wg-panel-filter: saturate(1.8) blur(28px) brightness(.66);
  --wg-control: linear-gradient(180deg, #ffffff38, #ffffff20);
  --wg-control-filter: saturate(1.6) blur(14px);
`,
});

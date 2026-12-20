import { Color } from '../color.ts';
import { vec2, type Rect } from '../geometry.ts';
import type { PaintList } from '../gpu/paint-list.ts';
import type { Surface } from '../theme.ts';

export interface GaugeOptions {
  /** Diameter in points. Defaults to 64. */
  size?: number;
  /** Defaults to green. */
  tint?: Color;
  /** Ring width in points. Defaults to 11% of the diameter. */
  thickness?: number;
  /** Maximum label size in points. Defaults to 22% of the diameter. */
  labelSize?: number;
  /** Space inside the ring in points. Defaults to 9% of the diameter. */
  labelPadding?: number;
}

export interface SpinnerOptions {
  /** Diameter in points. Defaults to 24. */
  size?: number;
}

const tau = 2 * Math.PI;

export function drawGauge(paint: PaintList, surface: Surface, bounds: Rect, value: number, label: string, options: GaugeOptions) {
  const size = bounds.width();
  const radius = size / 2;
  const center = bounds.center();
  const width = Math.min(radius * 0.6, Math.max(1, options.thickness ?? size * 0.11));
  const track = surface.fillColor();
  paint.arc(center, radius, width, 0, tau, track, track);
  if (value > 0.001) {
    // Leave room for the round caps where the two ends meet.
    const cap = width / (radius - width / 2);
    const sweep = Math.min(value * tau, tau - cap * 0.35);
    const tint = options.tint ?? Color.GREEN;
    paint.arc(center, radius, width, -tau / 4, sweep, tint.lerp(Color.WHITE, 0.2), tint);
  }

  const glyphs = paint.glyphs;
  const room = radius - width - Math.max(0, options.labelPadding ?? size * 0.09);
  const font = options.labelSize ?? size * 0.22;
  if (!glyphs || !label || room <= 0 || font <= 0) return;
  let layout = glyphs.layout(label, { size: font, weight: 600 });
  // Match rust-glass's estimate of the ink height within a line box.
  const extent = () => Math.hypot(layout.width, layout.height * 0.74) / 2;
  if (extent() > room) {
    const fitted = Math.floor(font * room / extent() * 2) / 2;
    const style = { size: Math.min(font, Math.max(7, fitted)), weight: 600 };
    layout = glyphs.layout(label, style);
    if (extent() > room) layout = glyphs.layout('…', style);
  }
  if (extent() <= room) paint.textCentered(bounds, layout, surface.textColor());
}

export function drawSpinner(paint: PaintList, surface: Surface, bounds: Rect, time: number) {
  const center = bounds.center();
  const radius = bounds.width() / 2;
  const color = surface.textColor();
  const head = (time * 1.1 % 1) * 8;
  for (let i = 0; i < 8; i++) {
    const angle = i * tau / 8 - tau / 4;
    const spoke = vec2(Math.cos(angle), Math.sin(angle)).mul(radius);
    const age = ((head - i + 8) % 8) / 8;
    paint.line(center.add(spoke.mul(0.46)), center.add(spoke.mul(0.86)), radius * 0.2,
      color.alpha(0.12 + 0.62 * (1 - age) ** 1.8));
  }
}

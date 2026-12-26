import { vec2, type Vec2 } from './geometry.ts';
import { Corner, type Material } from './material.ts';

const NS = 'http://www.w3.org/2000/svg';
let serial = 0;

function bevel(depth: number, width: number) {
  const t = 1 - Math.min(1, depth / Math.max(.5, width));
  return 1 - Math.sqrt(1 - t * t);
}

// The same quarter-circle profile as the GPU lens, encoded as normalized XY offsets.
function displacement(w: number, h: number, radii: Vec2, power: number, m: Material) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const fit = Math.min(1, Math.min(w, h) * .49 / Math.max(.1, m.depth));
  const inner = m.refraction * Math.max(.35, fit);
  const outer = m.outerRefraction * fit;
  const scale = 2.02 * Math.max(Math.abs(inner), Math.abs(outer), .5);
  const pixels = ctx.createImageData(w, h);
  const rx = Math.max(.001, Math.min(radii.x, w / 2));
  const ry = Math.max(.001, Math.min(radii.y, h / 2));
  for (let y = 0; y < h; y++) {
    const dy = y + .5 - h / 2;
    const ey = Math.abs(dy) - h / 2;
    const qy = ey + ry;
    for (let x = 0; x < w; x++) {
      const dx = x + .5 - w / 2;
      const ex = Math.abs(dx) - w / 2;
      const qx = ex + rx;
      let depth = -Math.max(ex, ey);
      let nx = Number(ex > ey);
      let ny = Number(ey >= ex);
      if (qx > 0 && qy > 0 && power === 2 && rx === ry) {
        const distance = Math.hypot(qx, qy);
        depth = Math.max(0, rx - distance);
        nx = qx / distance;
        ny = qy / distance;
      } else if (qx > 0 && qy > 0) {
        // Match sd_squircle in the GPU shaders. The gradient converts distance
        // in normalized corner coordinates back to CSS pixels.
        const u = qx / rx;
        const v = qy / ry;
        const length = (u ** power + v ** power) ** (1 / power);
        const gx = (u / length) ** (power - 1) / rx;
        const gy = (v / length) ** (power - 1) / ry;
        const gradient = Math.max(Math.hypot(gx, gy), 1e-5);
        depth = Math.max(0, (1 - length) / gradient);
        nx = gx / gradient;
        ny = gy / gradient;
      }
      const shift = outer * bevel(depth, m.outerDepth * fit) - inner * bevel(depth, m.depth * fit);
      const offset = (y * w + x) * 4;
      pixels.data[offset] = 255 * (.5 + Math.sign(dx) * nx * shift / scale);
      pixels.data[offset + 1] = 255 * (.5 + Math.sign(dy) * ny * shift / scale);
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return { href: canvas.toDataURL(), scale };
}

/** Shared SVG displacement filters for surfaces whose styles and layout you control. */
export class Lenses {
  private readonly svg = document.createElementNS(NS, 'svg');
  private readonly filters = new Map<string, SVGFilterElement>();
  private readonly used = new Set<string>();

  /** Return a CSS url(#filter) in CSS pixels, or '' if no map can be created. */
  lens(width: number, height: number, corner: Corner, m: Material): string {
    const w = Math.ceil(width);
    const h = Math.ceil(height);
    // Large or collapsed surfaces are cheaper and safer to leave on native blur.
    if (!(w > 0 && h > 0) || w * h > 1_048_576 || Math.max(w, h) > 4096) return '';
    const [radii, power] = Corner.resolve(corner, vec2(w, h));
    const params = [radii.x, radii.y, power, m.refraction, m.depth, m.outerRefraction, m.outerDepth];
    if (!params.every(Number.isFinite) || power < 1) return '';
    const key = [w, h, ...params].join('/');
    this.used.add(key);
    let filter = this.filters.get(key);
    if (!filter) {
      const map = displacement(w, h, radii, power, m);
      if (!map) return '';
      filter = document.createElementNS(NS, 'filter');
      filter.id = 'web-glass-lens-' + ++serial;
      filter.setAttribute('filterUnits', 'userSpaceOnUse');
      filter.setAttribute('color-interpolation-filters', 'sRGB');
      const image = document.createElementNS(NS, 'feImage');
      for (const node of [filter, image]) {
        node.setAttribute('x', '0');
        node.setAttribute('y', '0');
        node.setAttribute('width', String(w));
        node.setAttribute('height', String(h));
      }
      image.setAttribute('href', map.href);
      image.setAttribute('result', 'offsets');
      const shift = document.createElementNS(NS, 'feDisplacementMap');
      shift.setAttribute('in', 'SourceGraphic');
      shift.setAttribute('in2', 'offsets');
      shift.setAttribute('scale', String(map.scale));
      shift.setAttribute('xChannelSelector', 'R');
      shift.setAttribute('yChannelSelector', 'G');
      filter.append(image, shift);
      this.filters.set(key, filter);
      this.svg.append(filter);
      if (!this.svg.isConnected) {
        this.svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
        this.svg.setAttribute('aria-hidden', 'true');
        document.body.append(this.svg);
      }
    }
    return 'url(#' + filter.id + ')';
  }

  /** Release filters not requested since the previous sweep. Visit every active surface first. */
  sweep() {
    for (const [key, filter] of this.filters) {
      if (this.used.has(key)) continue;
      filter.remove();
      this.filters.delete(key);
    }
    this.used.clear();
    if (!this.filters.size) this.svg.remove();
  }

  /** Remove all filters immediately, including those used in the current pass. */
  dispose() {
    this.used.clear();
    this.sweep();
  }
}

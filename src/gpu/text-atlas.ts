/**
 * A glyph atlas filled by the browser's 2D canvas: each label is drawn once at the pixel size it
 * is shown at and packed on shelves, its coverage in the alpha of white pixels. Copied to the GPU
 * with premultiplied alpha, the red channel is the coverage the shape shader reads.
 *
 * The browser smooths text for the colors it is drawn in. Light text is drawn white on clear,
 * which gives the same coverage as white on black. Dark text drawn that way comes out about half
 * as heavy again as on a light page, so it is drawn black on white in a scratch canvas and its
 * coverage read back from the pixels.
 */
import { ICON_STROKE, ICONS, type Icon } from '../icon.ts';
import { cssFont, type AtlasEntry, type GlyphSource, type TextLayout, type TextStyle } from './text.ts';

const MAX_LAYOUTS = 4096;
const SIZE = 2048;
// Room around each label for antialiasing and the linear filter.
const PAD = 2;

interface Shelf {
  y: number;
  height: number;
  x: number;
}

export class TextAtlas implements GlyphSource {
  readonly size = SIZE;
  private readonly canvas = new OffscreenCanvas(SIZE, SIZE);
  private readonly ctx = this.canvas.getContext('2d', { willReadFrequently: false })!;
  private readonly scratch = new OffscreenCanvas(256, 64);
  private readonly scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true })!;
  private readonly layouts = new Map<string, TextLayout>();
  private readonly entries = new Map<string, AtlasEntry>();
  private shelves: Shelf[] = [];
  private bottom = 0;
  private full = false;
  // Regions drawn since the last upload: x, y, width, height.
  private dirty: [number, number, number, number][] = [];

  layout(text: string, style: TextStyle): TextLayout {
    const key = `${cssFont(style, style.size)}|${text}`;
    let l = this.layouts.get(key);
    if (!l) {
      // Typing makes a new label of each line it changes, so the measures are forgotten now and then.
      if (this.layouts.size >= MAX_LAYOUTS) this.layouts.clear();
      this.ctx.font = cssFont(style, style.size);
      const m = this.ctx.measureText(text);
      l = { text, style, width: m.width, height: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent, ascent: m.fontBoundingBoxAscent };
      this.layouts.set(key, l);
    }
    return l;
  }

  entry(layout: TextLayout, px: number, dark: boolean): AtlasEntry | null {
    const font = cssFont(layout.style, px);
    const key = `${dark ? 'd' : 'l'}|${font}|${layout.text}`;
    const known = this.entries.get(key);
    if (known) return known;
    const ctx = this.ctx;
    ctx.font = font;
    const m = ctx.measureText(layout.text);
    const w = Math.ceil(m.width) + 2 * PAD;
    const h = Math.ceil(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) + 2 * PAD;
    const at = this.place(w, h);
    if (!at) {
      this.full = true;
      return null;
    }
    const [x, y] = at;
    const ascent = Math.ceil(m.fontBoundingBoxAscent);
    if (dark) this.drawDark(layout.text, font, x, y, w, h, ascent);
    else {
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(layout.text, x + PAD, y + PAD + ascent);
    }
    this.dirty.push([x, y, w, h]);
    const e: AtlasEntry = {
      uv: [x / SIZE, y / SIZE, (x + w) / SIZE, (y + h) / SIZE],
      size: [w, h],
      offset: [-PAD, -PAD - ascent],
    };
    this.entries.set(key, e);
    return e;
  }

  /**
   * Copies what was drawn since the last call into `texture`. When the atlas filled up during
   * the frame it starts over, and the labels missing from this frame are drawn from the next.
   */
  upload(device: GPUDevice, texture: GPUTexture) {
    for (const [x, y, w, h] of this.dirty) {
      device.queue.copyExternalImageToTexture(
        { source: this.canvas, origin: { x, y } },
        { texture, origin: { x, y }, premultipliedAlpha: true },
        [w, h],
      );
    }
    this.dirty = [];
    if (this.full) {
      this.ctx.clearRect(0, 0, SIZE, SIZE);
      this.entries.clear();
      this.shelves = [];
      this.bottom = 0;
      this.full = false;
    }
  }

  icon(icon: Icon, px: number): AtlasEntry | null {
    const key = `i|${icon}|${px}`;
    const known = this.entries.get(key);
    if (known) return known;
    const w = px + 2 * PAD;
    const at = this.place(w, w);
    if (!at) {
      this.full = true;
      return null;
    }
    const [x, y] = at;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x + PAD, y + PAD);
    ctx.scale(px / 24, px / 24);
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.lineWidth = ICON_STROKE;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [kind, d] of ICONS[icon]) {
      if (kind === 'fill') ctx.fill(new Path2D(d), 'nonzero');
      else ctx.stroke(new Path2D(d));
    }
    ctx.restore();
    this.dirty.push([x, y, w, w]);
    const e: AtlasEntry = { uv: [x / SIZE, y / SIZE, (x + w) / SIZE, (y + w) / SIZE], size: [w, w], offset: [-PAD, -PAD] };
    this.entries.set(key, e);
    return e;
  }

  // Black on white in the scratch canvas, then its darkness as the alpha of white in the atlas.
  private drawDark(text: string, font: string, x: number, y: number, w: number, h: number, ascent: number) {
    if (this.scratch.width < w || this.scratch.height < h) {
      this.scratch.width = Math.max(this.scratch.width, w);
      this.scratch.height = Math.max(this.scratch.height, h);
    }
    const s = this.scratchCtx;
    s.fillStyle = '#fff';
    s.fillRect(0, 0, w, h);
    s.font = font;
    s.fillStyle = '#000';
    s.textBaseline = 'alphabetic';
    s.fillText(text, PAD, PAD + ascent);
    const pixels = s.getImageData(0, 0, w, h);
    const p = pixels.data;
    for (let i = 0; i < p.length; i += 4) {
      p[i + 3] = 255 - p[i]!;
      p[i] = p[i + 1] = p[i + 2] = 255;
    }
    this.ctx.putImageData(pixels, x, y);
  }

  // The first shelf with room and a height close to `h`, or a new one below the others.
  private place(w: number, h: number): [number, number] | null {
    if (w > SIZE) return null;
    for (const s of this.shelves) {
      if (s.height >= h && s.height <= h * 1.3 && s.x + w <= SIZE) {
        const x = s.x;
        s.x += w;
        return [x, s.y];
      }
    }
    if (this.bottom + h > SIZE) return null;
    const shelf = { y: this.bottom, height: h, x: w };
    this.shelves.push(shelf);
    this.bottom += h;
    return [0, shelf.y];
  }
}

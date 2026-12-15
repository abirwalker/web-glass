/**
 * A glyph atlas filled by the browser's 2D canvas: each label is drawn once, white on clear, at
 * the pixel size it is shown at, and packed on shelves. Copied to the GPU with premultiplied
 * alpha, the red channel is the coverage the shape shader reads.
 */
import { cssFont, type AtlasEntry, type GlyphSource, type TextLayout, type TextStyle } from './text.ts';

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
      this.ctx.font = cssFont(style, style.size);
      const m = this.ctx.measureText(text);
      l = { text, style, width: m.width, height: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent, ascent: m.fontBoundingBoxAscent };
      this.layouts.set(key, l);
    }
    return l;
  }

  entry(layout: TextLayout, px: number): AtlasEntry | null {
    const font = cssFont(layout.style, px);
    const key = `${font}|${layout.text}`;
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
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(layout.text, x + PAD, y + PAD + ascent);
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

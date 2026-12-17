/**
 * An image the UI draws, such as album art in a card or a photo behind a panel. Make one once and
 * draw it every frame: the renderer uploads it to the GPU the first time it is drawn and frees it
 * after it has gone unused for a while.
 */

/** What a picture can be made from. It must be decoded: a loaded image, a bitmap, a canvas or a playing video. */
export type PictureSource = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement;

/** How a picture fills the rectangle it is drawn in. */
export type ImageFit = 'cover' | 'contain' | 'fill';

export class Picture {
  readonly source: PictureSource;
  /** @internal Counts {@link Picture.changed} calls, so the renderer knows to upload it again. */
  version = 0;

  constructor(source: PictureSource) {
    this.source = source;
  }

  /** Loads and decodes the image at `url`. */
  static async load(url: string): Promise<Picture> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load ${url}: ${res.status}`);
    return new Picture(await createImageBitmap(await res.blob()));
  }

  /** Its size in pixels, 0 while it has nothing to show, such as a video before its first frame. */
  get width(): number {
    const s = this.source;
    return 'naturalWidth' in s ? s.naturalWidth : 'videoWidth' in s ? s.videoWidth : s.width;
  }
  get height(): number {
    const s = this.source;
    return 'naturalHeight' in s ? s.naturalHeight : 'videoHeight' in s ? s.videoHeight : s.height;
  }

  /** Call after drawing into a canvas source, or for each new frame of a video, to show the new pixels. */
  changed() {
    this.version++;
  }
}

/**
 * Where a picture `w` by `h` goes in `rect`'s width and height for `fit`, as the part of `rect`
 * it covers and the part of the picture shown there, both from 0 to 1.
 */
export function fitPicture(w: number, h: number, rw: number, rh: number, fit: ImageFit): { box: [number, number, number, number]; uv: [number, number, number, number] } {
  if (fit === 'fill' || w <= 0 || h <= 0 || rw <= 0 || rh <= 0) return { box: [0, 0, 1, 1], uv: [0, 0, 1, 1] };
  const k = (w / h) / (rw / rh);
  if (fit === 'cover') {
    // Wider than the rectangle: crop the sides; taller: crop the top and bottom.
    return k > 1 ? { box: [0, 0, 1, 1], uv: [(1 - 1 / k) / 2, 0, (1 + 1 / k) / 2, 1] } : { box: [0, 0, 1, 1], uv: [0, (1 - k) / 2, 1, (1 + k) / 2] };
  }
  return k > 1 ? { box: [0, (1 - 1 / k) / 2, 1, (1 + 1 / k) / 2], uv: [0, 0, 1, 1] } : { box: [(1 - k) / 2, 0, (1 + k) / 2, 1], uv: [0, 0, 1, 1] };
}

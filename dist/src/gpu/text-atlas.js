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
import { ICON_STROKE, ICONS } from '../icon.js';
import { cssFont } from './text.js';
const MAX_LAYOUTS = 4096;
const SIZE = 2048;
// Room around each label for antialiasing and the linear filter.
const PAD = 2;
export class TextAtlas {
    size = SIZE;
    canvas = new OffscreenCanvas(SIZE, SIZE);
    ctx = this.canvas.getContext('2d', { willReadFrequently: false });
    scratch = new OffscreenCanvas(256, 64);
    scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true });
    layouts = new Map();
    entries = new Map();
    shelves = [];
    frame = 0;
    // Regions drawn since the last upload: x, y, width, height and optional premultiplied pixels.
    dirty = [];
    layout(text, style) {
        const key = `${cssFont(style, style.size)}|${text}`;
        let l = this.layouts.get(key);
        if (!l) {
            // Typing makes a new label of each line it changes, so the measures are forgotten now and then.
            if (this.layouts.size >= MAX_LAYOUTS)
                this.layouts.clear();
            this.ctx.font = cssFont(style, style.size);
            const m = this.ctx.measureText(text);
            l = { text, style, width: m.width, height: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent, ascent: m.fontBoundingBoxAscent };
            this.layouts.set(key, l);
        }
        return l;
    }
    entry(layout, px, dark) {
        const font = cssFont(layout.style, px);
        const key = `${dark ? 'd' : 'l'}|${font}|${layout.text}`;
        const known = this.lookup(key);
        if (known)
            return known;
        const ctx = this.ctx;
        ctx.font = font;
        const m = ctx.measureText(layout.text);
        const w = Math.ceil(m.width) + 2 * PAD;
        const h = Math.ceil(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) + 2 * PAD;
        const at = this.place(w, h);
        if (!at)
            return null;
        const { x, shelf } = at;
        const y = shelf.y;
        const ascent = Math.ceil(m.fontBoundingBoxAscent);
        if (dark)
            this.dirty.push([x, y, w, h, this.drawDark(layout.text, font, w, h, ascent)]);
        else {
            ctx.fillStyle = '#fff';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(layout.text, x + PAD, y + PAD + ascent);
            this.dirty.push([x, y, w, h]);
        }
        const e = {
            uv: [x / SIZE, y / SIZE, (x + w) / SIZE, (y + h) / SIZE],
            size: [w, h],
            offset: [-PAD, -PAD - ascent],
        };
        shelf.keys.push(key);
        this.entries.set(key, { entry: e, shelf, frame: this.frame });
        return e;
    }
    upload(device, texture) {
        for (const [x, y, w, h, pixels] of this.dirty) {
            if (pixels) {
                device.queue.writeTexture({ texture, origin: { x, y } }, pixels, { bytesPerRow: w * 4 }, [w, h]);
                continue;
            }
            device.queue.copyExternalImageToTexture({ source: this.canvas, origin: { x, y } }, { texture, origin: { x, y }, premultipliedAlpha: true }, [w, h]);
        }
        this.dirty = [];
        this.frame++;
    }
    uploadWebGL(gl) {
        this.frame++;
        if (!this.dirty.length)
            return;
        try {
            for (const [x, y, w, h, pixels] of this.dirty) {
                // Dark glyph pixels already contain premultiplied coverage.
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !pixels);
                gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, pixels ? 0 : x);
                gl.pixelStorei(gl.UNPACK_SKIP_ROWS, pixels ? 0 : y);
                if (pixels)
                    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                else
                    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
            }
        }
        finally {
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        }
        this.dirty = [];
    }
    icon(icon, px) {
        const key = `i|${icon}|${px}`;
        const known = this.lookup(key);
        if (known)
            return known;
        const w = px + 2 * PAD;
        const at = this.place(w, w);
        if (!at)
            return null;
        const { x, shelf } = at;
        const y = shelf.y;
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(x + PAD, y + PAD);
        ctx.scale(px / 24, px / 24);
        ctx.fillStyle = ctx.strokeStyle = '#fff';
        ctx.lineWidth = ICON_STROKE;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const [kind, d] of ICONS[icon]) {
            if (kind === 'fill')
                ctx.fill(new Path2D(d), 'nonzero');
            else
                ctx.stroke(new Path2D(d));
        }
        ctx.restore();
        this.dirty.push([x, y, w, w]);
        const e = { uv: [x / SIZE, y / SIZE, (x + w) / SIZE, (y + w) / SIZE], size: [w, w], offset: [-PAD, -PAD] };
        shelf.keys.push(key);
        this.entries.set(key, { entry: e, shelf, frame: this.frame });
        return e;
    }
    drawDark(text, font, w, h, ascent) {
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
        // Match the premultiplied white coverage of a canvas upload.
        for (let i = 0; i < p.length; i += 4) {
            p[i] = p[i + 1] = p[i + 2] = p[i + 3] = 255 - p[i];
        }
        return p;
    }
    lookup(key) {
        const cached = this.entries.get(key);
        if (!cached)
            return null;
        cached.frame = cached.shelf.frame = this.frame;
        return cached.entry;
    }
    place(w, h) {
        if (w > SIZE || h > SIZE)
            return null;
        for (const shelf of this.shelves) {
            if (shelf.height >= h && shelf.height <= h * 1.3 && shelf.x + w <= SIZE) {
                const x = shelf.x;
                shelf.x += w;
                shelf.frame = this.frame;
                return { x, shelf };
            }
        }
        // Quads already in the paint list reference their original texture coordinates.
        // When the atlas fills, reclaim only shelves untouched since the last upload.
        const last = this.shelves.at(-1);
        const bottom = last ? last.y + last.height : 0;
        if (bottom + h <= SIZE) {
            const shelf = { y: bottom, height: h, x: w, frame: this.frame, keys: [] };
            this.shelves.push(shelf);
            return { x: 0, shelf };
        }
        let y = 0;
        let start = 0;
        for (let i = 0; i <= this.shelves.length; i++) {
            const next = this.shelves[i];
            if (next && next.frame !== this.frame)
                continue;
            if ((next?.y ?? SIZE) - y >= h) {
                const shelf = { y, height: h, x: w, frame: this.frame, keys: [] };
                const removed = this.shelves.splice(start, i - start, shelf);
                for (const old of removed) {
                    for (const key of old.keys)
                        this.entries.delete(key);
                }
                if (removed.length)
                    this.ctx.clearRect(0, y, SIZE, (next?.y ?? SIZE) - y);
                return { x: 0, shelf };
            }
            if (next)
                y = next.y + next.height;
            start = i + 1;
        }
        // A single live label can pin a whole shelf. Reuse gaps without moving its UVs.
        for (const shelf of this.shelves) {
            if (shelf.height < h)
                continue;
            const live = shelf.keys.filter(key => this.entries.get(key).frame === this.frame);
            const left = (key) => this.entries.get(key).entry.uv[0] * SIZE;
            live.sort((a, b) => left(a) - left(b));
            let x = 0;
            for (const key of live) {
                if (left(key) - x >= w)
                    break;
                x = left(key) + this.entries.get(key).entry.size[0];
            }
            if (x + w > SIZE)
                continue;
            shelf.keys = shelf.keys.filter(key => {
                const start = left(key);
                if (start >= x + w || start + this.entries.get(key).entry.size[0] <= x)
                    return true;
                this.entries.delete(key);
                return false;
            });
            shelf.frame = this.frame;
            shelf.x = Math.max(shelf.x, x + w);
            this.ctx.clearRect(x, shelf.y, w, h);
            return { x, shelf };
        }
        return null;
    }
}

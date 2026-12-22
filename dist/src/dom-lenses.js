const NS = 'http://www.w3.org/2000/svg';
let serial = 0;
function bevel(depth, width) {
    const t = 1 - Math.min(1, depth / Math.max(.5, width));
    return 1 - Math.sqrt(1 - t * t);
}
// The same quarter-circle profile as the GPU lens, encoded as normalized XY offsets.
function displacement(w, h, radius, m) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    const fit = Math.min(1, Math.min(w, h) * .49 / Math.max(.1, m.depth));
    const inner = m.refraction * Math.max(.35, fit);
    const outer = m.outerRefraction * fit;
    const scale = 2.02 * Math.max(Math.abs(inner), Math.abs(outer), .5);
    const pixels = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const dx = x + .5 - w / 2;
            const dy = y + .5 - h / 2;
            const qx = Math.abs(dx) - w / 2 + radius;
            const qy = Math.abs(dy) - h / 2 + radius;
            const cx = Math.max(qx, 0);
            const cy = Math.max(qy, 0);
            const len = Math.hypot(cx, cy);
            const depth = Math.max(0, radius - len - Math.min(0, Math.max(qx, qy)));
            const shift = outer * bevel(depth, m.outerDepth * fit) - inner * bevel(depth, m.depth * fit);
            const nx = len ? cx / len : Number(qx > qy);
            const ny = len ? cy / len : Number(qy >= qx);
            const offset = (y * w + x) * 4;
            pixels.data[offset] = 255 * (.5 + Math.sign(dx) * nx * shift / scale);
            pixels.data[offset + 1] = 255 * (.5 + Math.sign(dy) * ny * shift / scale);
            pixels.data[offset + 3] = 255;
        }
    }
    ctx.putImageData(pixels, 0, 0);
    return { href: canvas.toDataURL(), scale };
}
export class Lenses {
    svg = document.createElementNS(NS, 'svg');
    filters = new Map();
    used = new Set();
    lens(width, height, radius, m) {
        const w = Math.ceil(width);
        const h = Math.ceil(height);
        // Large or collapsed surfaces are cheaper and safer to leave on native blur.
        if (!w || !h || w * h > 1_048_576 || Math.max(w, h) > 4096)
            return '';
        const key = [w, h, Math.round(radius), m.refraction, m.depth, m.outerRefraction, m.outerDepth].join('/');
        this.used.add(key);
        let filter = this.filters.get(key);
        if (!filter) {
            const map = displacement(w, h, Math.round(radius), m);
            if (!map)
                return '';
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
    sweep() {
        for (const [key, filter] of this.filters) {
            if (this.used.has(key))
                continue;
            filter.remove();
            this.filters.delete(key);
        }
        this.used.clear();
        if (!this.filters.size)
            this.svg.remove();
    }
}

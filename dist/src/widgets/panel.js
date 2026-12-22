import { newKey } from '../adapt.js';
/** A fixed glass surface. Reuse the panel across frames and update `rect` to move it. */
export class Panel {
    rect;
    corner;
    material;
    padding;
    adaptive;
    order;
    /** @internal Stable identity for both the layer and its backdrop measurements. */
    key = newKey();
    constructor(rect, options = {}) {
        this.rect = rect;
        this.corner = options.corner ?? 28;
        this.material = options.material;
        this.padding = options.padding ?? 14;
        this.adaptive = options.adaptive ?? false;
        this.order = options.order ?? 'bar';
    }
}

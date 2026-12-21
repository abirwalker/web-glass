import { newKey } from '../adapt.ts';
import type { Rect } from '../geometry.ts';
import type { Corner, Material } from '../material.ts';
import type { Order } from '../ui/context.ts';

export interface PanelOptions {
  /** Corner radius or shape. Defaults to a radius of 28 points. */
  corner?: Corner;
  /** Defaults to the current theme's thick glass. */
  material?: Material;
  /** Space between the glass edge and the content, in points. Defaults to 14. */
  padding?: number;
  /** Let a small panel adapt its appearance to the backdrop. Defaults to false. */
  adaptive?: boolean;
  /** Defaults to the bar layer, above content and below floating windows. */
  order?: Order;
}

/** A fixed glass surface. Reuse the panel across frames and update `rect` to move it. */
export class Panel {
  rect: Rect;
  corner: Corner;
  material: Material | undefined;
  padding: number;
  adaptive: boolean;
  order: Order;
  /** @internal Stable identity for both the layer and its backdrop measurements. */
  readonly key = newKey();

  constructor(rect: Rect, options: PanelOptions = {}) {
    this.rect = rect;
    this.corner = options.corner ?? 28;
    this.material = options.material;
    this.padding = options.padding ?? 14;
    this.adaptive = options.adaptive ?? false;
    this.order = options.order ?? 'bar';
  }
}

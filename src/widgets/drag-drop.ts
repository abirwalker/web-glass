import { backdropSurface, newKey } from '../adapt.ts';
import { Rect, vec2, type Vec2 } from '../geometry.ts';
import type { Icon } from '../icon.ts';
import { Glass } from '../material.ts';
import type { Context } from '../ui/context.ts';
import type { Ui } from '../ui/ui.ts';

/** Share one group across sources and destinations that accept the same payload. */
export class DragGroup<T> {
  /** @internal The type of an item may not change between pickup and drop. */
  declare private readonly payload: (value: T) => T;
}

export interface DragItem<T> {
  readonly value: T;
  readonly label: string;
  readonly icon?: Icon;
}

export interface ReorderMove {
  readonly from: number;
  readonly to: number;
}

interface Target {
  id: string;
  group: object;
  rect: Rect;
  layer: number;
}

interface Source extends Target {
  item: DragItem<unknown>;
}

/** @internal Targets are resolved against the frame the user saw, even if drawn before the source. */
export class DragState {
  private readonly sources = new Map<string, Source>();
  private readonly targets: Target[] = [];
  private readonly key = newKey();
  private carried: Source | null = null;
  private target: string | null = null;
  private position: Vec2 | null = null;
  private released = false;

  get registered() {
    return this.sources.size > 0 || this.targets.length > 0 || !!this.carried;
  }

  get dragging() {
    return this.position !== null;
  }

  clearLayer(layer: number) {
    for (const [id, source] of this.sources) if (source.layer === layer) this.sources.delete(id);
    for (let i = this.targets.length - 1; i >= 0; i--) {
      if (this.targets[i]!.layer === layer) this.targets.splice(i, 1);
    }
    if (this.carried?.layer === layer) this.cancel();
  }

  begin(ctx: Context, active: string | null, release: Vec2 | null, blocked: (layer: number) => boolean,
    compare: (a: number, b: number) => number) {
    const pointer = release ?? ctx.pointer();
    const source = active === null ? undefined : this.sources.get(active);
    if (this.carried && (!this.sources.has(this.carried.id) || !ctx.isTopModal(this.carried.layer) ||
        (this.position && source?.id !== this.carried.id))) this.cancel();
    if (source && pointer && ctx.isTopModal(source.layer) && !this.carried && pointer.sub(ctx.pressOrigin()).length() > 6) {
      this.carried = source;
      this.position = pointer;
    }
    this.target = null;
    if (this.carried && this.position && pointer) {
      this.position = pointer;
      this.released = release !== null;
      let best: Target | undefined;
      for (const target of this.targets) {
        if (target.group !== this.carried.group || !target.rect.contains(pointer) || blocked(target.layer)) continue;
        if (!best || compare(target.layer, best.layer) >= 0) best = target;
      }
      this.target = best?.id ?? null;
    }
    this.targets.length = 0;
    this.sources.clear();
    if ((this.carried || source) && ctx.takeKey('Escape')) {
      if (this.carried && !this.position) ctx.setFocus(this.carried.id, true);
      this.cancel();
      ctx.requestRepaint();
      return true;
    }
    return false;
  }

  cancel() {
    this.carried = null;
    this.position = null;
    this.target = null;
    this.released = false;
  }

  source<T>(ui: Ui, group: DragGroup<T>, id: string, rect: Rect, item: DragItem<T>, handle: Rect) {
    const ctx = ui.ctx;
    const source = { id, group, item, rect, layer: ctx.paint.layer };
    const r = ui.interact(id, handle, 'click');
    if (ctx.isInert) return false;
    this.sources.set(id, source);
    ctx.focusable(id, handle);
    if (r.clicked && !r.released && !this.position) {
      if (this.carried?.id === id) this.cancel();
      else this.carried = source;
      ctx.requestRepaint();
    }
    const picked = this.carried?.id === id;
    if (r.hovered) ctx.cursor = 'grab';
    ui.describe(id, handle, { role: 'button', label: `${picked ? 'Cancel moving' : 'Move'} ${item.label}` });
    ui.focusRing(id, handle, 8);
    if (picked && !this.position) ctx.paint.stroke(rect, 8, 2, ctx.theme.accent);
    return picked;
  }

  zone<T>(ui: Ui, group: DragGroup<T>, id: string, rect: Rect, label: string): DragItem<T> | null {
    const ctx = ui.ctx;
    if (ctx.isInert) return null;
    const visible = rect.intersect(ui.clip);
    if (visible.isPositive()) this.targets.push({ id, group, rect: visible, layer: ctx.paint.layer });
    const source = this.carried;
    if (!source || source.group !== group) return null;
    const keyboard = !this.position;
    let accept = false;
    if (keyboard) {
      ctx.focusable(id, rect);
      ui.describe(id, rect, { role: 'button', label: `Drop ${source.item.label} on ${label}` });
      accept = ui.interact(id, rect, 'click').clicked;
      ui.focusRing(id, rect, 8);
    }
    if (this.target === id && this.position && visible.contains(this.position)) {
      ctx.paint.stroke(rect.shrink(1), 8, 2, ctx.theme.accent);
      accept = this.released;
    }
    if (!accept) return null;
    if (keyboard) ctx.setFocus(source.id, true);
    this.cancel();
    ctx.requestRepaint();
    // Only this exact DragGroup<T> can have supplied the payload.
    return source.item as DragItem<T>;
  }

  end(ctx: Context) {
    const source = this.carried;
    if (!source) return;
    if (this.released || this.sources.get(source.id)?.group !== source.group) {
      this.cancel();
      ctx.requestRepaint();
      return;
    }
    if (!this.position) return;
    ctx.cursor = 'grabbing';
    const rect = source.rect.translate(this.position.sub(ctx.pressOrigin()));
    const p = ctx.paint;
    ctx.withLayer(ctx.layer('drag-preview', 'tooltip'), () => {
      const glass = Glass.of(rect, 12, ctx.theme.thick);
      const surface = backdropSurface(ctx.adapter.prepare(this.key, glass, true));
      p.addGlass(glass);
      const { label, icon } = source.item;
      const ink = surface.textColor();
      const y = rect.center().y;
      if (icon) p.icon(vec2(rect.min.x + 20, y), 18, icon, ink);
      if (p.glyphs) {
        const text = p.glyphs.layout(label, { size: ctx.theme.bodySize, weight: 600 });
        const left = rect.min.x + (icon ? 40 : 12);
        const clip = p.clip;
        p.clip = rect.shrink(4);
        p.text(vec2(left, y - text.height / 2), text, ink);
        p.clip = clip;
      }
    });
  }
}

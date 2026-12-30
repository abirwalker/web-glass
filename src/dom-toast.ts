import { cssFont } from './gpu/text.ts';
import type { Ui } from './ui/ui.ts';
import { Toast, type ToastOptions, type ToastLine } from './widgets/toast.ts';

/** Native status labels over an existing canvas. The positioned host must cover the canvas
 * in the same CSS coordinates. Call draw(ui) each frame in place of ui.toast(stack). */
export class DomToast extends Toast {
  readonly region: HTMLDivElement;
  private readonly nodes = new Map<number, HTMLDivElement>();
  private readonly counts = new Map<number, number>();

  constructor(host: HTMLElement, options: ToastOptions = {}) {
    super(options);
    this.region = host.ownerDocument.createElement('div');
    this.region.setAttribute('role', 'status');
    this.region.setAttribute('aria-live', 'polite');
    this.region.setAttribute('aria-atomic', 'true');
    this.region.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    host.append(this.region);
  }

  private renderLine = ({ item, layout, position, clip, color, opacity }: ToastLine) => {
    let node = this.nodes.get(item.id);
    if (!node) {
      node = this.region.ownerDocument.createElement('div');
      node.style.cssText = 'position:absolute;inset:0';
      this.nodes.set(item.id, node);
      if (!item.open) node.setAttribute('aria-hidden', 'true');
      this.region.prepend(node);
    }
    const index = this.counts.get(item.id) ?? 0;
    this.counts.set(item.id, index + 1);
    if (!index) {
      if (!item.open && !node.hasAttribute('aria-hidden')) node.setAttribute('aria-hidden', 'true');
      node.style.opacity = String(opacity * color.a);
      node.style.color = `rgb(${color.r * 255} ${color.g * 255} ${color.b * 255})`;
      node.style.clipPath = `inset(${clip.min.y}px calc(100% - ${clip.max.x}px) calc(100% - ${clip.max.y}px) ${clip.min.x}px)`;
    }
    let span = node.children.item(index) as HTMLSpanElement | null;
    if (!span) {
      span = node.ownerDocument.createElement('span');
      span.style.cssText = 'position:absolute;top:0;left:0;white-space:pre;letter-spacing:normal;text-transform:none';
      if (index) node.append(' ');
      node.append(span);
    }
    if (span.textContent !== layout.text) span.textContent = layout.text;
    span.style.font = cssFont(layout.style, layout.style.size);
    span.style.lineHeight = `${layout.height}px`;
    span.style.transform = `translate(${position.x}px,${position.y}px)`;
  };

  draw(ui: Ui): number | null {
    this.counts.clear();
    const acted = ui.toast(this, this.renderLine);
    for (const [id, node] of this.nodes) {
      const count = this.counts.get(id);
      if (!count) {
        node.remove();
        this.nodes.delete(id);
      } else {
        while (node.childElementCount > count) {
          node.lastElementChild!.remove();
          node.lastChild!.remove();
        }
      }
    }
    return acted;
  }

  dispose() {
    this.dismiss();
    this.nodes.clear();
    this.counts.clear();
    this.region.remove();
  }
}

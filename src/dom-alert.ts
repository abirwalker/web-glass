import { Spring, tuning } from './animation.ts';
import { Lenses } from './dom-lenses.ts';
import { ICONS, type Icon } from './icon.ts';
import { Corner, Material } from './material.ts';

export type DomAlertActionKind = 'default' | 'cancel' | 'destructive';

export interface DomAlertAction {
  readonly label: string;
  readonly kind?: DomAlertActionKind;
}

export interface DomAlertOptions {
  /** Short heading of the alert. */
  title: string;
  /** Optional body text explaining the choice. */
  message?: string;
  /** Optional built-in Web Glass icon drawn above the title. */
  icon?: Icon;
  /** Action buttons shown at the bottom. Defaults to a single `OK` action. */
  actions?: readonly DomAlertAction[];
  /** Skip the SVG lens while retaining native backdrop blur. */
  blurOnly?: boolean;
  /** Whether Escape triggers the cancel action (or closes a non-destructive alert). Default: `true`. */
  escapeCancels?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const STYLE_ATTR = 'data-web-glass-alert-style';
let alertSerial = 0;

function ensureStyle() {
  if (document.head.querySelector(`style[${STYLE_ATTR}]`)) return;
  const style = document.createElement('style');
  style.setAttribute(STYLE_ATTR, '');
  style.textContent = `
dialog[data-wg-alert]:modal {
  overscroll-behavior: contain;
}
dialog[data-wg-alert][open] {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  box-sizing: border-box;
  width: min(320px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 22px 22px 20px;
  border: 0;
  border-radius: 28px;
  color: #fff;
  font: 400 14px/1.45 system-ui, -apple-system, sans-serif;
  box-shadow: inset 0 1px 1px #ffffff38, inset 0 -1px 2px #ffffff26, 0 20px 48px rgb(0 0 0 / 46%);
  overflow: auto;
}
dialog[data-wg-alert]::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: rgb(0 0 0 / calc(0.42 * var(--wg-alert-scrim, 0)));
  backdrop-filter: blur(calc(4px * var(--wg-alert-scrim, 0)));
  -webkit-backdrop-filter: blur(calc(4px * var(--wg-alert-scrim, 0)));
}
dialog[data-wg-alert] .wg-alert-icon {
  width: 28px;
  height: 28px;
  margin-bottom: 10px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}
dialog[data-wg-alert] .wg-alert-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
  color: #fff;
  text-wrap: balance;
}
dialog[data-wg-alert] .wg-alert-message {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.4;
  color: rgb(255 255 255 / 68%);
  text-wrap: balance;
  overflow-wrap: anywhere;
}
dialog[data-wg-alert] .wg-alert-actions {
  display: grid;
  gap: 8px;
  width: 100%;
  margin: 18px 0 0;
}
dialog[data-wg-alert] .wg-alert-actions[data-layout="row"] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
dialog[data-wg-alert] .wg-alert-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 8px 16px;
  border: 0;
  border-radius: 999px;
  font: 600 14px/1.2 system-ui, -apple-system, sans-serif;
  cursor: pointer;
  transition: background-color 140ms ease, transform 120ms ease;
}
dialog[data-wg-alert] .wg-alert-btn:active {
  transform: scale(0.97);
}
dialog[data-wg-alert] .wg-alert-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="cancel"] {
  background: rgb(255 255 255 / 13%);
  color: #fff;
  box-shadow: inset 0 1px 1px #ffffff30, inset 0 -1px 1px #ffffff18, inset 0 0 0 1px #ffffff14;
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="cancel"]:hover {
  background: rgb(255 255 255 / 21%);
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="destructive"] {
  background: rgb(255 69 58 / 28%);
  color: #ff9a93;
  box-shadow: inset 0 1px 1px rgb(255 210 206 / 26%), inset 0 -1px 1px rgb(255 150 144 / 14%), inset 0 0 0 1px rgb(255 110 102 / 28%);
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="destructive"]:hover {
  background: rgb(255 69 58 / 42%);
  color: #ffb8b3;
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="default"] {
  background: #fafafa;
  color: #141416;
  box-shadow: 0 4px 14px rgb(0 0 0 / 22%);
}
dialog[data-wg-alert] .wg-alert-btn[data-kind="default"]:hover {
  background: #e6e6eb;
}
@media (prefers-reduced-motion: reduce) {
  dialog[data-wg-alert] .wg-alert-btn:active {
    transform: none;
  }
}`;
  document.head.append(style);
}

/** Modal glass confirmation/notice dialog backed by native `<dialog>` and Web Glass `Lenses`. */
export class Alert {
  readonly element = document.createElement('dialog');
  private readonly lenses = new Lenses();
  private readonly resize = new ResizeObserver(() => this.refresh());
  private readonly opaque = matchMedia('(prefers-reduced-transparency: reduce)');
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly spring = new Spring(0);
  private readonly escapeCancels: boolean;
  private frame = 0;
  private last = 0;
  private opening = false;
  private closing = false;
  private simple: boolean;
  private pendingValue: string | null = null;
  private resolveOpen: ((value: number | null) => void) | null = null;

  set blurOnly(value: boolean) {
    this.simple = value;
    this.refresh();
  }

  get blurOnly() {
    return this.simple;
  }

  constructor(options: DomAlertOptions) {
    const id = `wg-alert-${++alertSerial}`;
    const actions: readonly DomAlertAction[] = options.actions?.length
      ? options.actions : [{ label: 'OK', kind: 'default' }];
    this.simple = options.blurOnly ?? false;
    this.escapeCancels = options.escapeCancels ?? true;
    const destructive = actions.some(a => a.kind === 'destructive');

    const dialog = this.element;
    dialog.setAttribute('data-wg-alert', '');
    dialog.setAttribute('aria-labelledby', `${id}-title`);

    if (options.icon) {
      const icon = document.createElementNS(SVG_NS, 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('class', 'wg-alert-icon');
      icon.style.color = destructive ? '#ff7b72' : '#0a84ff';
      for (const [kind, d] of ICONS[options.icon]) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        if (kind === 'fill') {
          path.setAttribute('fill', 'currentColor');
          path.setAttribute('stroke', 'none');
        }
        icon.append(path);
      }
      dialog.append(icon);
    }

    const title = document.createElement('h1');
    title.id = `${id}-title`;
    title.className = 'wg-alert-title';
    title.textContent = options.title;
    dialog.append(title);

    if (options.message) {
      const message = document.createElement('p');
      message.id = `${id}-message`;
      message.className = 'wg-alert-message';
      message.textContent = options.message;
      dialog.setAttribute('aria-describedby', message.id);
      dialog.append(message);
    }

    const form = document.createElement('form');
    form.method = 'dialog';
    form.className = 'wg-alert-actions';
    if (actions.length === 2) form.dataset.layout = 'row';
    const safeFocusIndex = destructive
      ? Math.max(0, actions.findIndex(a => a.kind === 'cancel'))
      : Math.max(0, actions.findIndex(a => (a.kind ?? 'default') === 'default'));

    actions.forEach((action, index) => {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = String(index);
      button.className = 'wg-alert-btn';
      button.dataset.kind = action.kind ?? 'default';
      button.textContent = action.label;
      if (index === safeFocusIndex) button.autofocus = true;
      form.append(button);
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const submitter = event.submitter as HTMLButtonElement | null;
      const idx = submitter ? Number(submitter.value) : Number.NaN;
      this.dismiss(Number.isInteger(idx) ? idx : null);
    });
    dialog.append(form);

    const dismissCancel = () => {
      if (!this.escapeCancels || this.closing) return;
      const cancelIndex = actions.findIndex(a => a.kind === 'cancel');
      const fallback = cancelIndex >= 0 ? cancelIndex
        : actions.length === 1 && actions[0]!.kind !== 'destructive' ? 0 : null;
      this.dismiss(fallback);
    };
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Tab') {
        event.stopPropagation();
        return;
      }
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation();
        event.preventDefault();
        dismissCancel();
      }
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      dismissCancel();
    });
    dialog.addEventListener('close', () => {
      const raw = dialog.returnValue;
      dialog.returnValue = '';
      this.cleanup();
      const parsed = raw === '' ? null : Number(raw);
      const result = parsed !== null && Number.isInteger(parsed) ? parsed : null;
      const resolve = this.resolveOpen;
      this.resolveOpen = null;
      resolve?.(result);
    });
  }

  /** Shows the modal alert and resolves with the chosen action index, or `null` if dismissed. */
  open(container?: HTMLElement): Promise<number | null> {
    if (this.resolveOpen) return Promise.resolve(null);
    ensureStyle();
    const host = container ?? (document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body);
    host.append(this.element);
    this.closing = false;
    this.opening = true;
    this.pendingValue = null;
    this.element.inert = false;
    this.element.returnValue = '';
    this.spring.set(this.motion.matches ? 1 : 0);
    this.element.showModal();
    this.resize.observe(this.element);
    this.opaque.addEventListener('change', this.refresh);
    this.motion.addEventListener('change', this.animate);
    this.refresh();
    this.animate();
    return new Promise(resolve => {
      this.resolveOpen = resolve;
    });
  }

  /** Animates the alert closed and resolves `open()` with `choice`. */
  dismiss(choice: number | null = null) {
    if (!this.element.open || this.closing) return;
    this.opening = false;
    this.closing = true;
    this.element.inert = true;
    this.pendingValue = choice === null ? '' : String(choice);
    if (this.motion.matches) {
      this.finishClose();
      return;
    }
    this.animate();
  }

  /** Immediately closes and removes the alert without waiting for the exit animation. */
  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.opening = false;
    this.closing = false;
    this.pendingValue = '';
    if (this.element.open) {
      this.element.close('');
    } else {
      this.cleanup();
      const resolve = this.resolveOpen;
      this.resolveOpen = null;
      resolve?.(null);
    }
  }

  private finishClose() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const value = this.pendingValue ?? '';
    this.pendingValue = null;
    if (this.element.open) this.element.close(value);
  }

  private cleanup() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.opening = false;
    this.closing = false;
    this.resize.disconnect();
    this.opaque.removeEventListener('change', this.refresh);
    this.motion.removeEventListener('change', this.animate);
    this.lenses.dispose();
    this.element.style.removeProperty('backdrop-filter');
    this.element.style.removeProperty('opacity');
    this.element.style.removeProperty('transform');
    this.element.style.removeProperty('--wg-alert-scrim');
    this.element.inert = false;
    this.element.remove();
  }

  private refresh = () => {
    const el = this.element;
    if (!el.open) return;
    const opaque = this.opaque.matches || !CSS.supports('backdrop-filter', 'blur(1px)');
    el.style.background = opaque ? '#27272c' : 'var(--wg-panel, rgb(22 20 32 / 58%))';
    const lens = opaque || this.simple ? '' : this.lenses.lens(el.offsetWidth, el.offsetHeight, Corner.radius(28), Material.THICK);
    el.style.backdropFilter = opaque ? 'none'
      : this.simple ? 'saturate(140%) blur(24px) brightness(0.9)'
      : `var(--wg-panel-filter, saturate(${Material.THICK.saturation}) blur(${Material.THICK.blur}px) brightness(0.84)) ` + lens;
    this.lenses.sweep();
  };

  private animate = () => {
    cancelAnimationFrame(this.frame);
    this.last = performance.now();
    this.tick(this.last);
  };

  private tick = (now: number) => {
    const goal = this.opening ? 1 : 0;
    if (this.motion.matches) this.spring.set(goal);
    const dt = Math.min(Math.max(0, now - this.last) / 1000, 0.05);
    const moving = this.spring.step(goal, this.opening ? tuning(0.32, 0.84) : tuning(0.22, 1), dt);
    this.last = now;
    const t = Math.min(1, Math.max(0, this.spring.value));
    const scale = this.motion.matches ? 1 : 0.92 + 0.08 * t;
    this.element.style.opacity = String(t);
    this.element.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`;
    this.element.style.setProperty('--wg-alert-scrim', t.toFixed(3));
    if (moving && (!this.closing || t > 0.01)) {
      this.frame = requestAnimationFrame(this.tick);
    } else if (this.closing) {
      this.finishClose();
    }
  };
}

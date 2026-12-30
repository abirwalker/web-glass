import { Spring, tuning } from './animation.ts';
import { Lenses } from './dom-lenses.ts';
import { ICONS } from './icon.ts';
import { Corner, Material } from './material.ts';

export interface ToastOptions {
  placement?: 'top' | 'bottom';
  /** Time in seconds before dismissal. Zero keeps the toast until dismissed. */
  duration?: number;
  inset?: number;
  /** Skip the SVG lens while retaining native backdrop blur. */
  blurOnly?: boolean;
}

const ns = 'http://www.w3.org/2000/svg';

/** Append element to a positioned container. A new message replaces the previous status. */
export class Toast {
  readonly element = document.createElement('div');
  readonly label = document.createElement('span');
  private readonly icon = document.createElementNS(ns, 'svg');
  private readonly lenses = new Lenses();
  private readonly resize = new ResizeObserver(() => this.refresh());
  private readonly opaque = matchMedia('(prefers-reduced-transparency: reduce)');
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly spring = new Spring(0);
  private readonly direction: number;
  private readonly duration: number;
  private timer?: number;
  private frame = 0;
  private last = 0;
  private open = false;
  private simple: boolean;

  set blurOnly(value: boolean) {
    this.simple = value;
    this.refresh();
  }

  get blurOnly() {
    return this.simple;
  }

  constructor(options: ToastOptions = {}) {
    const { element, icon, label } = this;
    const placement = options.placement ?? 'top';
    this.direction = placement === 'top' ? -1 : 1;
    this.simple = options.blurOnly ?? false;
    this.duration = options.duration ?? 3.5;
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    element.setAttribute('aria-atomic', 'true');
    element.style.cssText = `
      position:absolute; left:50%; translate:-50% 0; z-index:1; pointer-events:none;
      box-sizing:border-box; width:max-content; max-width:min(440px, 100% - 32px);
      min-height:42px; padding:10px 16px; align-items:center; gap:8px;
      border-radius:22px; color:white; font:500 14px/20px system-ui,sans-serif;
      box-shadow:inset 0 1px 1px #ffffff38,inset 0 -1px 2px #ffffff26,0 8px 20px #0003;`;
    element.style[placement] = (options.inset ?? 18) + 'px';
    element.hidden = true;
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.cssText = 'width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round';
    label.style.cssText = 'min-width:0;overflow-wrap:anywhere;white-space:normal;text-wrap:balance';
    element.append(icon, label);
  }

  show(message: string, symbol: 'Check' | 'Info' | 'Warning' = 'Info') {
    this.icon.replaceChildren(...ICONS[symbol].map(([kind, d]) => {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      if (kind === 'fill') {
        path.setAttribute('fill', 'currentColor');
        path.setAttribute('stroke', 'none');
      }
      return path;
    }));
    this.element.hidden = false;
    this.element.style.display = 'flex';
    this.label.textContent = message;
    this.open = true;
    this.resize.observe(this.element);
    this.opaque.addEventListener('change', this.refresh);
    this.motion.addEventListener('change', this.animate);
    this.refresh();
    this.animate();
    window.clearTimeout(this.timer);
    if (this.duration > 0) this.timer = window.setTimeout(() => this.dismiss(), this.duration * 1000);
  }

  dismiss() {
    if (!this.open) return;
    this.open = false;
    window.clearTimeout(this.timer);
    this.animate();
  }

  private refresh = () => {
    const el = this.element;
    if (el.hidden) return;
    const opaque = this.opaque.matches || !CSS.supports('backdrop-filter', 'blur(1px)');
    el.style.background = opaque ? '#242424' : 'var(--wg-panel, rgb(24 24 24 / 48%))';
    const lens = opaque || this.simple ? '' : this.lenses.lens(el.offsetWidth, el.offsetHeight, Corner.radius(22), Material.THICK);
    el.style.backdropFilter = opaque ? 'none' : this.simple ? 'blur(18px)' : 'var(--wg-panel-filter, saturate(155%) blur(18px)) ' + lens;
    this.lenses.sweep();
  };

  private animate = () => {
    cancelAnimationFrame(this.frame);
    this.last = performance.now();
    this.tick(this.last);
  };

  private tick = (now: number) => {
    const goal = this.open ? 1 : 0;
    if (this.motion.matches) this.spring.set(goal);
    const moving = this.spring.step(goal, this.open ? tuning(.34, .84) : tuning(.24, 1), Math.max(0, now - this.last) / 1000);
    this.last = now;
    const t = Math.min(1, Math.max(0, this.spring.value));
    this.element.style.opacity = String(t);
    this.element.style.transform = `translateY(${this.direction * 18 * (1 - t)}px) scale(${.92 + .08 * t})`;
    if (moving) this.frame = requestAnimationFrame(this.tick);
    else if (!this.open) this.clear();
  };

  clear() {
    this.open = false;
    this.spring.set(0);
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.opaque.removeEventListener('change', this.refresh);
    this.motion.removeEventListener('change', this.animate);
    this.lenses.dispose();
    this.element.style.removeProperty('backdrop-filter');
    this.element.style.removeProperty('display');
    this.element.hidden = true;
    this.label.textContent = '';
  }

  dispose() {
    this.clear();
    this.element.remove();
  }
}

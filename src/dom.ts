import { rect, vec2, type Rect } from './geometry.ts';
import { PaintList } from './gpu/paint-list.ts';
import { createRenderer, WebGLRenderer } from './gpu/webgl.ts';
import { Corner, Glass, Material } from './material.ts';
import { Adapter } from './adapt.ts';
import { Button, ICON_GAP, tinted } from './widgets/button.ts';
import { ICONS } from './icon.ts';
import { Surface, Theme } from './theme.ts';
import { Press, applyPress } from './widgets/press.ts';
import { Lenses } from './dom-lenses.ts';
export { Lenses };
export { DomSwitch, DomCheckbox, DomSegmented } from './dom-controls.ts';
export { DomToast } from './dom-toast.ts';
export { DomSelect, DomMorphSelect, DomMenu, type DomMenuItem } from './dom-select.ts';

export type GlassMode = 'webgpu' | 'webgl2' | 'svg' | 'css';
export interface GlassLayerOptions {
  /** A positioned, non-scrolling host for one stacking plane. Defaults to the viewport. */
  container?: HTMLElement;
  theme?: Theme;
  /** Pixels to refract, stretched to the host. HTML siblings are not included. */
  backdrop?: HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement | HTMLImageElement | ImageBitmap;
  backend?: GlassMode | 'auto';
  /** Continuously refresh a moving source. For WebGL producers use capture() in their draw tick instead. */
  live?: boolean;
  zIndex?: number;
}

export interface GlassOptions {
  material?: 'regular' | 'clear' | 'thick' | Material;
  radius?: number;
  /** CSS background for the no-GPU path, for example a translucent brand color. */
  fallbackColor?: string;
  /** Apply --web-glass-scale, --web-glass-x and --web-glass-y to a child so the measured control stays still. */
  interactive?: boolean;
  refraction?: number;
  /** Only the GPU paths split light into separate color channels. */
  dispersion?: number;
}

type Renderer = Awaited<ReturnType<typeof createRenderer>>;
type Item = {
  element: HTMLElement;
  material: Material;
  radius?: number;
  fallbackColor: string;
  press?: Press;
  button?: Button;
  controller: AbortController;
  id: string;
  previous: string | null;
};

const owners = new WeakSet<HTMLElement>();
let serial = 0;

function measure(item: Item, host: HTMLElement, origin: DOMRect, full: Rect) {
  const { element } = item;
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const bounds = rect(box.left - origin.left, box.top - origin.top, box.width, box.height);
  let opacity = Number(style.opacity);
  let clip = full;
  for (let p = element.parentElement; p && p !== host; p = p.parentElement) {
    const s = getComputedStyle(p);
    opacity *= Number(s.opacity);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const b = p.getBoundingClientRect();
    const x = s.overflowX !== 'visible';
    const y = s.overflowY !== 'visible';
    clip = clip.intersect(rect(x ? b.left + p.clientLeft - origin.left : 0, y ? b.top + p.clientTop - origin.top : 0,
      x ? p.clientWidth : full.width(), y ? p.clientHeight : full.height()));
  }
  const css = style.borderTopLeftRadius;
  const limit = Math.min(box.width, box.height) / 2;
  const corner = item.button?.corner;
  const buttonRadius = typeof corner === 'number' ? corner : corner && 'radius' in corner ? corner.radius : limit;
  const radius = item.button ? buttonRadius : item.radius ?? (css.endsWith('%') ? parseFloat(css) * limit / 50 : parseFloat(css) || 0);
  const visible = element.isConnected && style.visibility === 'visible' && opacity > 0 && bounds.intersect(clip).isPositive();
  return { item, bounds, clip, opacity, visible, radius: Math.max(0, Math.min(radius, limit)) };
}

/** All attached controls sample the same source. Attach back to front within one stacking plane. */
export function createGlassLayer(options: GlassLayerOptions = {}) {
  const { container, backdrop, backend = 'auto', live = false } = options;
  const host = container ?? document.body;
  const items = new Map<HTMLElement, Item>();
  const theme = new Theme();
  const adapter = new Adapter();
  const paint = new PaintList();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const controller = new AbortController();
  const { signal } = controller;
  const lenses = new Lenses();
  const css = document.createElement('style');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'pointer-events:none;inset:0;width:100%;height:100%;display:none';
  canvas.style.position = container ? 'absolute' : 'fixed';
  if (options.zIndex !== undefined) canvas.style.zIndex = String(options.zIndex);
  const canLens = backend !== 'css' && /Chrom(e|ium)\//.test(navigator.userAgent)
    && CSS.supports('backdrop-filter', 'url(#lens)');
  let renderer: Renderer | undefined;
  let mode: GlassMode = canLens ? 'svg' : 'css';
  let raf = 0;
  let last = 0;
  let captured = false;
  let snapshot: OffscreenCanvas | undefined;
  let scaled: OffscreenCanvas | undefined;
  let stopped = false;
  let generation = 0;
  let transitioning = false;

  function invalidate() {
    if (!stopped && !raf && items.size) raf = requestAnimationFrame(draw);
  }

  const resize = new ResizeObserver(invalidate);
  resize.observe(host);
  const changes = new MutationObserver(records => {
    if (records.some(r => r.target !== canvas && !css.contains(r.target))) invalidate();
  });
  changes.observe(host, { attributes: true, subtree: true, childList: true, attributeFilter: ['class', 'hidden', 'style', 'disabled'] });
  window.addEventListener('resize', invalidate, { signal });
  document.addEventListener('scroll', invalidate, { signal, capture: true, passive: true });
  const trackMotion = () => {
    transitioning = true;
    invalidate();
  };
  host.addEventListener('transitionrun', trackMotion, { signal });
  host.addEventListener('animationstart', trackMotion, { signal });
  motion.addEventListener('change', invalidate, { signal });
  if (backdrop instanceof HTMLElement) {
    for (const event of ['load', 'loadeddata', 'seeked', 'resize']) backdrop.addEventListener(event, invalidate, { signal });
  }

  function lose() {
    generation++;
    if (renderer) renderer.onMeasured = null;
    renderer?.destroy();
    renderer = undefined;
    captured = false;
    canvas.style.display = 'none';
    invalidate();
  }

  async function init(restored = false) {
    if (!backdrop || backend === 'css' || backend === 'svg') return;
    if (stopped) return;
    const token = ++generation;
    try {
      const next = await createRenderer(canvas, restored ? 'webgl2' : backend, true);
      if (stopped || token !== generation) return next.destroy();
      renderer = next;
      next.onMeasured = () => {
        if (renderer === next && adapter.apply(next.takeStats())) invalidate();
      };
      if ('device' in next) void next.device.lost.then(() => { if (renderer === next) lose(); });
      if (backdrop instanceof HTMLElement && backdrop.parentElement === host) backdrop.after(canvas);
      else host.prepend(canvas);
    } catch {
      if (token === generation) lose();
    }
  }
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); lose(); }, { signal });
  canvas.addEventListener('webglcontextrestored', () => void init(true).then(invalidate), { signal });

  function source(width: number, height: number) {
    const src = snapshot ?? backdrop;
    if (!src) return;
    if (src instanceof HTMLVideoElement && src.readyState < 2) return;
    if (src instanceof HTMLImageElement && !src.complete) return;
    const w = 'videoWidth' in src ? src.videoWidth : 'naturalWidth' in src ? src.naturalWidth : src.width;
    const h = 'videoHeight' in src ? src.videoHeight : 'naturalHeight' in src ? src.naturalHeight : src.height;
    if (!w || !h) return;
    if (w === width && h === height) return src;
    scaled ??= new OffscreenCanvas(width, height);
    if (scaled.width !== width) scaled.width = width;
    if (scaled.height !== height) scaled.height = height;
    const ctx = scaled.getContext('2d')!;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(src, 0, 0, width, height);
    return scaled;
  }

  function draw(now: number) {
    raf = 0;
    const dt = last ? Math.min(1 / 24, (now - last) / 1000) : 1 / 60;
    last = now;
    const origin = container ? container.getBoundingClientRect() : new DOMRect(0, 0, document.documentElement.clientWidth, document.documentElement.clientHeight);
    if (container) {
      origin.x += container.clientLeft;
      origin.y += container.clientTop;
      origin.width = container.clientWidth;
      origin.height = container.clientHeight;
    }
    const full = rect(0, 0, origin.width, origin.height);
    const rows = Array.from(items.values(), item => measure(item, host, origin, full));
    if (transitioning) {
      transitioning = rows.some(({ item }) => {
        for (let el: HTMLElement | null = item.element; el && el !== host; el = el.parentElement) {
          if (el.getAnimations().some(a => a.playState === 'running')) return true;
        }
        return false;
      });
    }
    const visible = rows.some(row => row.visible);
    const ppp = window.devicePixelRatio || 1;
    const width = Math.round(origin.width * ppp);
    const height = Math.round(origin.height * ppp);
    Object.assign(theme, options.theme);
    theme.reduceMotion = motion.matches || !!options.theme?.reduceMotion;
    let gpu = false;
    let motionRules = '';
    if (renderer && visible && width && height) {
      try {
        const input = captured ? undefined : source(width, height);
        if (input || captured) {
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          adapter.begin(theme, dt);
          paint.begin({ ppp, glassTint: theme.glassTint, reduceTransparency: theme.reduceTransparency, increaseContrast: theme.increaseContrast });
          for (const { item, bounds, clip, opacity, visible, radius } of rows) {
            if (!visible) continue;
            paint.clip = clip;
            paint.opacity = opacity;
            if (item.button) {
              const frame = item.button.frame(bounds, theme, Surface.content(theme.dark), dt, adapter, !item.element.matches(':disabled'));
              if (frame.glass) paint.addGlass(frame.glass);
              const delta = frame.rect.center().sub(bounds.center());
              const { r, g, b, a } = frame.labelColor;
              motionRules += '[data-web-glass="' + item.id + '"]>[data-web-glass-content]{color:rgba(' + [r*255,g*255,b*255,a].join(',') +
                ');transform:translate(' + delta.x + 'px,' + delta.y + 'px) scale(' + frame.labelScale + ')}\n';
              if (frame.moving) invalidate();
              continue;
            }
            const press = item.press?.frame(bounds, theme, dt);
            const capsule = press && radius >= Math.min(bounds.width(), bounds.height()) / 2;
            const corner = capsule ? Corner.CAPSULE : Corner.circular(radius);
            const glass = Glass.of(press?.rect ?? bounds, corner, item.material);
            if (press) {
              applyPress(press, glass);
              if (press.moving) invalidate();
              if (!theme.reduceMotion && (press.moving || item.press?.isHeld())) {
                const delta = press.rect.center().sub(bounds.center());
                motionRules += '[data-web-glass="' + item.id + '"]{--web-glass-scale:' + press.scale.toFixed(4)
                  + ';--web-glass-x:' + delta.x.toFixed(2) + 'px;--web-glass-y:' + delta.y.toFixed(2) + 'px;}\n';
              }
            }
            paint.addGlass(glass);
          }
          if (adapter.moving()) invalidate();
          if (input) renderer.render(input, paint, { ppp });
          else if (renderer instanceof WebGLRenderer) renderer.render(null, paint, { ppp });
          gpu = true;
        }
      } catch {
        lose();
      }
    }
    mode = renderer && (gpu || !visible) ? ('device' in renderer ? 'webgpu' : 'webgl2') : canLens ? 'svg' : 'css';
    const display = gpu ? 'block' : 'none';
    if (canvas.style.display !== display) canvas.style.display = display;
    let rules = gpu ? motionRules : '';
    for (const { item, bounds, radius, visible } of rows) {
      const selector = '[data-web-glass="' + item.id + '"]';
      const accent = item.button?.fill(theme);
      const base = item.button ? (item.button.kind === 'clear' ? theme.clear : theme.regular) : item.material;
      const m = accent ? tinted(base, accent) : base;
      const lens = !gpu && canLens && visible
        ? lenses.lens(bounds.width(), bounds.height(), item.button?.corner ?? Corner.circular(Math.round(radius)), m) : '';
      const filter = gpu ? 'none' : 'blur(' + m.blur + 'px) saturate(140%) ' + lens;
      const fill = gpu ? 'transparent' : accent && m.tint ? 'rgba(' + [m.tint.r*255,m.tint.g*255,m.tint.b*255,m.tint.a].join(',') + ')' : item.fallbackColor;
      // A positioned canvas paints in front of unpositioned text, even with pointer-events disabled.
      if (gpu) {
        const z = options.zIndex === undefined ? '' : 'z-index:' + (options.zIndex + 1) + ';';
        rules += ':where(' + selector + '){position:relative;' + z + '}\n';
      }
      rules += selector + '{background:' + fill + ' !important;backdrop-filter:' + filter + ' !important;';
      if (gpu) rules += 'border-color:transparent;box-shadow:none;';
      else rules += '-webkit-backdrop-filter:' + filter + ' !important;';
      if (item.button) {
        const b = item.button;
        const m = b.metrics(theme);
        const color = accent || theme.dark ? 'white' : 'black';
        rules += 'box-sizing:border-box;border:none;height:' + m.height + 'px;min-width:' + (b.label ? b.minWidth : m.height)
          + 'px;padding:0 ' + (b.label ? m.pad : 0) + 'px;font:600 ' + m.font + 'px system-ui,sans-serif;color:' + color + ';';
      }
      if (item.button || item.radius !== undefined) rules += 'border-radius:' + radius + 'px;';
      rules += '}\n';
      if (!gpu && (item.press || item.button) && !theme.reduceMotion) rules += selector + ':active{scale:1.05}\n';
    }
    if (css.textContent !== rules) css.textContent = rules;
    lenses.sweep();
    if (transitioning || (live && visible && renderer && !captured && !snapshot)) invalidate();
    if (!raf) last = 0;
  }

  function detach(element: HTMLElement) {
    const item = items.get(element);
    if (!item) return;
    item.controller.abort();
    resize.unobserve(element);
    if (item.previous === null) element.removeAttribute('data-web-glass');
    else element.setAttribute('data-web-glass', item.previous);
    owners.delete(element);
    items.delete(element);
    if (!items.size) {
      cancelAnimationFrame(raf);
      raf = 0;
      canvas.style.display = 'none';
      css.remove();
      lenses.sweep();
    } else invalidate();
  }

  function attach(element: HTMLElement, settings: GlassOptions = {}) {
    if (stopped) throw Error('Glass layer destroyed');
    if (element === host || !host.contains(element)) throw Error('The control must be inside the layer container');
    if (owners.has(element)) throw Error('This element already has glass');
    const preset = settings.material ?? 'regular';
    const base = typeof preset === 'string' ? (options.theme ?? theme)[preset] : preset;
    const item: Item = {
      element, id: 'wg-' + ++serial, previous: element.getAttribute('data-web-glass'),
      controller: new AbortController(), radius: settings.radius,
      fallbackColor: settings.fallbackColor && CSS.supports('color', settings.fallbackColor)
        ? settings.fallbackColor : 'rgba(255,255,255,.16)',
      material: { ...base, refraction: settings.refraction ?? base.refraction, dispersion: settings.dispersion ?? base.dispersion },
    };
    if (settings.interactive) {
      item.press = new Press();
      bindInput(item);
    }
    if (!css.isConnected) document.head.append(css);
    element.setAttribute('data-web-glass', item.id);
    items.set(element, item);
    owners.add(element);
    resize.observe(element);
    invalidate();
    return () => { if (items.get(element) === item) detach(element); };
  }

  function bindInput(item: Item) {
    const { element, button, press } = item;
    const { signal } = item.controller;
    let pointer: number | undefined;
    let key = '';
    const point = (x: number, y: number) => {
      const box = container?.getBoundingClientRect();
      return vec2(x - (box?.x ?? 0) - (container?.clientLeft ?? 0), y - (box?.y ?? 0) - (container?.clientTop ?? 0));
    };
    function release() {
      pointer = undefined;
      key = '';
      button?.release(vec2(-1, -1));
      press?.up();
      invalidate();
    }
    element.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0 || (pointer !== undefined || key || button?.isHeld()) || element.matches(':disabled')) return;
      pointer = e.pointerId;
      const p = point(e.clientX, e.clientY);
      button?.press(p);
      press?.down(p);
      invalidate();
    }, { signal });
    window.addEventListener('pointermove', e => {
      if (e.pointerId !== pointer) return;
      const p = point(e.clientX, e.clientY);
      button?.pointer(p);
      press?.move(p, e.composedPath().includes(element));
      invalidate();
    }, { signal });
    window.addEventListener('pointerup', e => {
      if (e.pointerId === pointer && e.button === 0) release();
    }, { signal });
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointer) release(); }, { signal });
    window.addEventListener('blur', release, { signal });
    signal.addEventListener('abort', release);
    if (!button) return;
    element.addEventListener('keydown', e => {
      if (e.repeat || button.isHeld() || (e.key !== ' ' && e.key !== 'Enter') || element.matches(':disabled')) return;
      const b = element.getBoundingClientRect();
      key = e.key;
      button.press(point(b.left + b.width/2,b.top + b.height/2));
      invalidate();
    }, { signal });
    element.addEventListener('keyup', e => { if (key === e.key) release(); }, { signal });
    element.addEventListener('blur', () => { if (key) release(); }, { signal });
  }

  /** Bind a glass Button to a native control. Existing child nodes are preserved. Use one model per control. */
  function attachButton(element: HTMLButtonElement, button = new Button(element.textContent ?? '')) {
    if (button.kind === 'plain') throw Error('Plain buttons have no glass surface');
    const off = attach(element);
    const item = items.get(element)!;
    item.button = button;
    const { signal } = item.controller;
    const metrics = button.metrics(theme);
    const content = document.createElement('span');
    content.setAttribute('data-web-glass-content', '');
    content.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:' + ICON_GAP + 'px;pointer-events:none;white-space:nowrap';
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    if (button.icon) {
      icon.setAttribute('aria-hidden','true');
      icon.setAttribute('viewBox','0 0 24 24');
      icon.setAttribute('width',String(metrics.icon));
      icon.setAttribute('height',String(metrics.icon));
      icon.setAttribute('stroke-width','1.9');
      icon.setAttribute('stroke-linejoin','round');
      icon.setAttribute('stroke-linecap','round');
      for (const [type,d] of ICONS[button.icon]) {
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d',d);
        path.setAttribute('fill', type === 'fill' ? 'currentColor' : 'none');
        if (type === 'line') path.setAttribute('stroke','currentColor');
        icon.append(path);
      }
      content.append(icon);
    }
    const needsName = !button.label && button.icon && !element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby') && !element.textContent;
    if (needsName) element.setAttribute('aria-label', button.icon!);
    const generated = !element.hasChildNodes() && button.label ? document.createTextNode(button.label) : null;
    if (generated) content.append(generated);
    else content.append(...Array.from(element.childNodes));
    element.append(content);
    bindInput(item);
    signal.addEventListener('abort', () => {
      if (needsName && element.getAttribute('aria-label') === button.icon) element.removeAttribute('aria-label');
      icon.remove();
      generated?.remove();
      content.replaceWith(...Array.from(content.childNodes));
    });
    return off;
  }

  return {
    attach, attachButton, detach, invalidate,
    ready: init().then(() => {
      if (!stopped) {
        cancelAnimationFrame(raf);
        draw(performance.now());
      }
    }),
    get mode() { return mode; },
    /** Call synchronously after painting a WebGL backdrop, before its drawing buffer is discarded. */
    capture() {
      if (stopped || !backdrop || !(backdrop instanceof HTMLCanvasElement || backdrop instanceof OffscreenCanvas)) return;
      if (!backdrop.width || !backdrop.height) return;
      if (renderer instanceof WebGLRenderer) {
        try {
          renderer.capture(backdrop);
          captured = true;
          snapshot = undefined;
        } catch {
          lose();
        }
        invalidate();
        return;
      }
      if (!snapshot || snapshot.width !== backdrop.width || snapshot.height !== backdrop.height) {
        snapshot = new OffscreenCanvas(backdrop.width, backdrop.height);
      }
      const ctx = snapshot.getContext('2d')!;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(backdrop, 0, 0);
      invalidate();
    },
    destroy() {
      stopped = true;
      controller.abort();
      changes.disconnect();
      resize.disconnect();
      for (const element of items.keys()) detach(element);
      lenses.dispose();
      lose();
      canvas.remove();
      snapshot = scaled = undefined;
    },
  };
}

let shared: ReturnType<typeof createGlassLayer> | undefined;
let count = 0;

/** Attach native backdrop filters to a single HTML control. Call the returned function to detach. */
export function attachGlass(element: HTMLElement, options?: GlassOptions) {
  if (owners.has(element) || !document.body.contains(element) || element === document.body) {
    throw Error('Expected an unattached control inside the document body');
  }
  shared ??= createGlassLayer();
  const detach = shared.attach(element, options);
  count++;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    detach();
    if (--count === 0) {
      shared?.destroy();
      shared = undefined;
    }
  };
}

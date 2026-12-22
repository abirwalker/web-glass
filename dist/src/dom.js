import { rect, vec2 } from './geometry.js';
import { PaintList } from './gpu/paint-list.js';
import { createRenderer, WebGLRenderer } from './gpu/webgl.js';
import { Corner, Glass, Material } from './material.js';
import { Theme } from './theme.js';
import { Press, applyPress } from './widgets/press.js';
import { Lenses } from './dom-lenses.js';
const owners = new WeakSet();
let serial = 0;
function measure(item, host, origin, full) {
    const { element } = item;
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const bounds = rect(box.left - origin.left, box.top - origin.top, box.width, box.height);
    let opacity = Number(style.opacity);
    let clip = full;
    for (let p = element.parentElement; p && p !== host; p = p.parentElement) {
        const s = getComputedStyle(p);
        opacity *= Number(s.opacity);
        if (s.overflowX === 'visible' && s.overflowY === 'visible')
            continue;
        const b = p.getBoundingClientRect();
        const x = s.overflowX !== 'visible';
        const y = s.overflowY !== 'visible';
        clip = clip.intersect(rect(x ? b.left + p.clientLeft - origin.left : 0, y ? b.top + p.clientTop - origin.top : 0, x ? p.clientWidth : full.width(), y ? p.clientHeight : full.height()));
    }
    const css = style.borderTopLeftRadius;
    const limit = Math.min(box.width, box.height) / 2;
    const radius = item.radius ?? (css.endsWith('%') ? parseFloat(css) * limit / 50 : parseFloat(css) || 0);
    const visible = element.isConnected && style.visibility === 'visible' && opacity > 0 && bounds.intersect(clip).isPositive();
    return { item, bounds, clip, opacity, visible, radius: Math.max(0, Math.min(radius, limit)) };
}
/** All attached controls sample the same source. Attach back to front within one stacking plane. */
export function createGlassLayer(options = {}) {
    const { container, backdrop, backend = 'auto', live = false } = options;
    const host = container ?? document.body;
    const items = new Map();
    const theme = new Theme();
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
    if (options.zIndex !== undefined)
        canvas.style.zIndex = String(options.zIndex);
    const canLens = backend !== 'css' && /Chrom(e|ium)\//.test(navigator.userAgent)
        && CSS.supports('backdrop-filter', 'url(#lens)');
    let renderer;
    let mode = canLens ? 'svg' : 'css';
    let raf = 0;
    let last = 0;
    let captured = false;
    let snapshot;
    let scaled;
    let stopped = false;
    let generation = 0;
    let transitioning = false;
    function invalidate() {
        if (!stopped && !raf && items.size)
            raf = requestAnimationFrame(draw);
    }
    const resize = new ResizeObserver(invalidate);
    resize.observe(host);
    const changes = new MutationObserver(records => {
        if (records.some(r => r.target !== canvas && !css.contains(r.target)))
            invalidate();
    });
    changes.observe(host, { attributes: true, subtree: true, childList: true, attributeFilter: ['class', 'hidden', 'style'] });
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
        for (const event of ['load', 'loadeddata', 'seeked', 'resize'])
            backdrop.addEventListener(event, invalidate, { signal });
    }
    function lose() {
        generation++;
        renderer?.destroy();
        renderer = undefined;
        captured = false;
        canvas.style.display = 'none';
        invalidate();
    }
    async function init(restored = false) {
        if (!backdrop || backend === 'css' || backend === 'svg')
            return;
        if (stopped)
            return;
        const token = ++generation;
        try {
            const next = await createRenderer(canvas, restored ? 'webgl2' : backend, true);
            if (stopped || token !== generation)
                return next.destroy();
            renderer = next;
            if ('device' in next)
                void next.device.lost.then(() => { if (renderer === next)
                    lose(); });
            if (backdrop instanceof HTMLElement && backdrop.parentElement === host)
                backdrop.after(canvas);
            else
                host.prepend(canvas);
        }
        catch {
            if (token === generation)
                lose();
        }
    }
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); lose(); }, { signal });
    canvas.addEventListener('webglcontextrestored', () => void init(true).then(invalidate), { signal });
    function source(width, height) {
        const src = snapshot ?? backdrop;
        if (!src)
            return;
        if (src instanceof HTMLVideoElement && src.readyState < 2)
            return;
        if (src instanceof HTMLImageElement && !src.complete)
            return;
        const w = 'videoWidth' in src ? src.videoWidth : 'naturalWidth' in src ? src.naturalWidth : src.width;
        const h = 'videoHeight' in src ? src.videoHeight : 'naturalHeight' in src ? src.naturalHeight : src.height;
        if (!w || !h)
            return;
        if (w === width && h === height)
            return src;
        scaled ??= new OffscreenCanvas(width, height);
        if (scaled.width !== width)
            scaled.width = width;
        if (scaled.height !== height)
            scaled.height = height;
        const ctx = scaled.getContext('2d');
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(src, 0, 0, width, height);
        return scaled;
    }
    function draw(now) {
        raf = 0;
        const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 60;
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
                for (let el = item.element; el && el !== host; el = el.parentElement) {
                    if (el.getAnimations().some(a => a.playState === 'running'))
                        return true;
                }
                return false;
            });
        }
        const visible = rows.some(row => row.visible);
        const ppp = window.devicePixelRatio || 1;
        const width = Math.round(origin.width * ppp);
        const height = Math.round(origin.height * ppp);
        theme.reduceMotion = motion.matches;
        let gpu = false;
        let motionRules = '';
        if (renderer && visible && width && height) {
            try {
                const input = captured ? undefined : source(width, height);
                if (input || captured) {
                    if (canvas.width !== width)
                        canvas.width = width;
                    if (canvas.height !== height)
                        canvas.height = height;
                    paint.begin({ ppp, glassTint: theme.glassTint, reduceTransparency: false, increaseContrast: false });
                    for (const { item, bounds, clip, opacity, visible, radius } of rows) {
                        if (!visible)
                            continue;
                        const press = item.press?.frame(bounds, theme, dt);
                        const capsule = press && radius >= Math.min(bounds.width(), bounds.height()) / 2;
                        const corner = capsule ? Corner.CAPSULE : Corner.circular(radius);
                        const glass = Glass.of(press?.rect ?? bounds, corner, item.material);
                        if (press) {
                            applyPress(press, glass);
                            if (press.moving)
                                invalidate();
                            if (!motion.matches && (press.moving || item.press?.isHeld())) {
                                const delta = press.rect.center().sub(bounds.center());
                                motionRules += '[data-web-glass="' + item.id + '"]{--web-glass-scale:' + press.scale.toFixed(4)
                                    + ';--web-glass-x:' + delta.x.toFixed(2) + 'px;--web-glass-y:' + delta.y.toFixed(2) + 'px;}\n';
                            }
                        }
                        paint.clip = clip;
                        paint.opacity = opacity;
                        paint.addGlass(glass);
                    }
                    if (input)
                        renderer.render(input, paint, { ppp });
                    else if (renderer instanceof WebGLRenderer)
                        renderer.render(null, paint, { ppp });
                    gpu = true;
                }
            }
            catch {
                lose();
            }
        }
        mode = renderer && (gpu || !visible) ? ('device' in renderer ? 'webgpu' : 'webgl2') : canLens ? 'svg' : 'css';
        const display = gpu ? 'block' : 'none';
        if (canvas.style.display !== display)
            canvas.style.display = display;
        let rules = gpu ? motionRules : '';
        for (const { item, bounds, radius, visible } of rows) {
            const selector = '[data-web-glass="' + item.id + '"]';
            const m = item.material;
            const lens = !gpu && canLens && visible ? lenses.lens(bounds.width(), bounds.height(), radius, m) : '';
            const filter = gpu ? 'none' : 'blur(' + m.blur + 'px) saturate(140%) ' + lens;
            const fill = gpu ? 'transparent' : item.fallbackColor;
            // A positioned canvas paints in front of unpositioned text, even with pointer-events disabled.
            if (gpu) {
                const z = options.zIndex === undefined ? '' : 'z-index:' + (options.zIndex + 1) + ';';
                rules += ':where(' + selector + '){position:relative;' + z + '}\n';
            }
            rules += selector + '{background:' + fill + ' !important;backdrop-filter:' + filter + ' !important;';
            if (gpu)
                rules += 'border-color:transparent;box-shadow:none;';
            else
                rules += '-webkit-backdrop-filter:' + filter + ' !important;';
            if (item.radius !== undefined)
                rules += 'border-radius:' + radius + 'px;';
            rules += '}\n';
            if (!gpu && item.press && !motion.matches)
                rules += selector + ':active{scale:1.05}\n';
        }
        if (css.textContent !== rules)
            css.textContent = rules;
        lenses.sweep();
        if (transitioning || (live && visible && renderer && !captured && !snapshot))
            invalidate();
        if (!raf)
            last = 0;
    }
    function detach(element) {
        const item = items.get(element);
        if (!item)
            return;
        item.controller.abort();
        resize.unobserve(element);
        if (item.previous === null)
            element.removeAttribute('data-web-glass');
        else
            element.setAttribute('data-web-glass', item.previous);
        owners.delete(element);
        items.delete(element);
        if (!items.size) {
            cancelAnimationFrame(raf);
            raf = 0;
            canvas.style.display = 'none';
            css.remove();
            lenses.sweep();
        }
        else
            invalidate();
    }
    function attach(element, settings = {}) {
        if (stopped)
            throw Error('Glass layer destroyed');
        if (element === host || !host.contains(element))
            throw Error('The control must be inside the layer container');
        if (owners.has(element))
            throw Error('This element already has glass');
        const preset = settings.material ?? 'regular';
        const base = typeof preset === 'string' ? { clear: Material.CLEAR, thick: Material.THICK, regular: Material.REGULAR }[preset] : preset;
        const item = {
            element, id: 'wg-' + ++serial, previous: element.getAttribute('data-web-glass'),
            controller: new AbortController(), radius: settings.radius,
            fallbackColor: settings.fallbackColor && CSS.supports('color', settings.fallbackColor)
                ? settings.fallbackColor : 'rgba(255,255,255,.16)',
            material: { ...base, refraction: settings.refraction ?? base.refraction, dispersion: settings.dispersion ?? base.dispersion },
        };
        if (settings.interactive) {
            const press = item.press = new Press();
            const { signal } = item.controller;
            let pointer;
            const point = (e) => {
                const b = container?.getBoundingClientRect();
                return vec2(e.clientX - (b?.left ?? 0) - (container?.clientLeft ?? 0), e.clientY - (b?.top ?? 0) - (container?.clientTop ?? 0));
            };
            element.addEventListener('pointerdown', e => {
                if (!e.isPrimary || e.button !== 0 || element.matches(':disabled'))
                    return;
                pointer = e.pointerId;
                press.down(point(e));
                invalidate();
            }, { signal });
            window.addEventListener('pointermove', e => {
                if (e.pointerId !== pointer)
                    return;
                press.move(point(e), e.composedPath().includes(element));
                invalidate();
            }, { signal, passive: true });
            const release = (e) => {
                if (pointer === undefined || (e && e.pointerId !== pointer))
                    return;
                pointer = undefined;
                press.up();
                invalidate();
            };
            window.addEventListener('pointerup', release, { signal });
            window.addEventListener('pointercancel', release, { signal });
            window.addEventListener('blur', () => release(), { signal });
        }
        if (!css.isConnected)
            document.head.append(css);
        element.setAttribute('data-web-glass', item.id);
        items.set(element, item);
        owners.add(element);
        resize.observe(element);
        invalidate();
        return () => { if (items.get(element) === item)
            detach(element); };
    }
    return {
        attach, detach, invalidate,
        ready: init().then(() => {
            if (!stopped) {
                cancelAnimationFrame(raf);
                draw(performance.now());
            }
        }),
        get mode() { return mode; },
        /** Call synchronously after painting a WebGL backdrop, before its drawing buffer is discarded. */
        capture() {
            if (stopped || !backdrop || !(backdrop instanceof HTMLCanvasElement || backdrop instanceof OffscreenCanvas))
                return;
            if (!backdrop.width || !backdrop.height)
                return;
            if (renderer instanceof WebGLRenderer) {
                try {
                    renderer.capture(backdrop);
                    captured = true;
                    snapshot = undefined;
                }
                catch {
                    lose();
                }
                invalidate();
                return;
            }
            if (!snapshot || snapshot.width !== backdrop.width || snapshot.height !== backdrop.height) {
                snapshot = new OffscreenCanvas(backdrop.width, backdrop.height);
            }
            const ctx = snapshot.getContext('2d');
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(backdrop, 0, 0);
            invalidate();
        },
        destroy() {
            stopped = true;
            controller.abort();
            changes.disconnect();
            resize.disconnect();
            for (const element of items.keys())
                detach(element);
            lose();
            canvas.remove();
            snapshot = scaled = undefined;
        },
    };
}
let shared;
let count = 0;
/** Attach native backdrop filters to a single HTML control. Call the returned function to detach. */
export function attachGlass(element, options) {
    if (owners.has(element) || !document.body.contains(element) || element === document.body) {
        throw Error('Expected an unattached control inside the document body');
    }
    shared ??= createGlassLayer();
    const detach = shared.attach(element, options);
    count++;
    let active = true;
    return () => {
        if (!active)
            return;
        active = false;
        detach();
        if (--count === 0) {
            shared?.destroy();
            shared = undefined;
        }
    };
}

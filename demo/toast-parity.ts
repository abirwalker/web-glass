import { Context, createRenderer, listen, MorphSelect as CanvasMorphSelect, runFrames, Theme, Toast, Ui, rect, vec2 } from '../src/index.ts';
import { DomSelect, DomToast, DomMorphSelect } from '../src/dom.ts';

const reference = document.querySelector<HTMLCanvasElement>('#reference')!;
const native = document.querySelector<HTMLCanvasElement>('#native')!;
const url = new URL(location.href);
const standard = url.searchParams.get('picker') === 'standard';
const alternative = document.querySelector<HTMLAnchorElement>('#alternative')!;
if (standard) {
  url.searchParams.delete('picker');
  alternative.textContent = 'Try MorphSelect';
} else url.searchParams.set('picker', 'standard');
alternative.href = url.href;
const timed = document.querySelector<HTMLInputElement>('#timed')!;
const motion = document.querySelector<HTMLInputElement>('#motion')!;
const preference = matchMedia('(prefers-reduced-motion: reduce)');
const messages = {
  Check: 'Song link copied',
  Info: 'Added lyrics for 2 songs.',
  Warning: 'Play a song first, then add a lyrics file for it.',
};

async function start() {
  const requested = url.searchParams.get('backend');
  const backend = requested === 'webgl2' || requested === 'webgpu' ? requested : 'auto';
  const [left, right] = await Promise.all([createRenderer(reference, backend), createRenderer(native, backend)]);
  const theme = new Theme();
  const contrast = matchMedia('(prefers-contrast: more)');
  const transparency = matchMedia('(prefers-reduced-transparency: reduce)');
  function syncAppearance() {
    theme.increaseContrast = contrast.matches;
    theme.reduceTransparency = transparency.matches;
  }
  syncAppearance();
  theme.reduceMotion = motion.checked = preference.matches;
  const a = new Context(theme), b = new Context(theme);
  a.glyphs = left.text;
  b.glyphs = right.text;
  const toastOptions = { maxVisible: 1, placement: 'bottom', inset: 36 } as const;
  const original = new Toast(toastOptions), html = new DomToast(native.parentElement!, toastOptions);
  const Picker = standard ? DomSelect : DomMorphSelect;
  const options = ['Photo', 'Stripes', 'Dark', 'Light'];
  const canvasPicker = new CanvasMorphSelect(options, 0, {width:124});
  const picker = new Picker(native.parentElement!, 'Backdrop', options,
    () => loop.wake(), 0, standard ? {} : {width:124});
  const backdrop = picker.trigger;
  backdrop.id = 'backdrop';
  picker.root.id = 'picker';
  picker.onchange = (_, index) => {
    canvasPicker.selected = index;
    resize();
  };
  if (!standard) {
    reference.removeAttribute('aria-hidden');
    listen(reference, a);
    // Both panes show the same message; only the native status region should announce it.
    const mirror = a.accessHost!;
    a.accessHost = {
      update: (nodes, focus, byKey) => mirror.update(nodes.filter(node => node.role !== 'status'), focus, byKey),
    };
    document.addEventListener('pointerdown', event => {
      if (event.target !== reference && canvasPicker.open) {
        canvasPicker.open = false;
        loop.wake();
      }
    });
  }
  const art = document.createElement('canvas');
  const brush = art.getContext('2d')!;
  const photo = new Image();
  photo.src = 'photo.jpg';
  let width = 0, height = 0, scale = 1;
  function resize() {
    width = reference.clientWidth;
    height = reference.clientHeight;
    scale = devicePixelRatio;
    for (const canvas of [art, reference, native]) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    brush.setTransform(scale, 0, 0, scale, 0, 0);
    const value = picker.value();
    brush.fillStyle = value === 'Light' ? '#f3f2ee' : '#202530';
    brush.fillRect(0, 0, width, height);
    if (value === 'Photo' && photo.naturalWidth) {
      const k = Math.max(width / photo.width, height / photo.height);
      brush.drawImage(photo, (width-photo.width*k)/2, (height-photo.height*k)/2, photo.width*k, photo.height*k);
    } else if (value === 'Stripes') {
      brush.transform(1, 0, -.5, 1, 0, 0);
      brush.fillStyle = '#f2b251';
      for (let x = 0; x < width+height; x += 48) brush.fillRect(x, 0, 22, height);
    }
    loop.wake();
  }
  const loop = runFrames(a, left, now => {
    b.adapter.apply(right.takeStats());
    const size = vec2(width, height);
    a.begin(size, scale, now/1000);
    b.begin(size, scale, now/1000);
    const area = rect(width-198, 14, 184, height-28);
    const domUi = new Ui(b, area, 'backdrop');
    domUi.align = 'end';
    if (!standard) {
      const canvasUi = new Ui(a, area, 'backdrop');
      canvasUi.align = 'end';
      if (canvasUi.name('Canvas backdrop').morphSelect(canvasPicker)) {
        picker.selected = canvasPicker.selected;
        resize();
      }
    }
    picker.draw(domUi);
    new Ui(a, a.screen).toast(original);
    html.draw(new Ui(b, b.screen));
    a.end();
    b.end();
    left.render(art, a.paint, { ppp: scale });
    right.render(art, b.paint, { ppp: scale });
    if (b.wantsRepaint()) a.requestRepaint();
  });
  right.onMeasured = () => { if (b.adapter.apply(right.takeStats())) loop.wake(); };
  for (const canvas of [reference, native]) {
    canvas.onpointermove = event => {
      const point = vec2(event.offsetX, event.offsetY);
      if (standard || canvas !== reference) a.pointerMove(point);
      b.pointerMove(point);
    };
    canvas.onpointerleave = () => { a.pointerCancel(); b.pointerCancel(); };
  }
  let current: keyof typeof messages = 'Check';
  function show(icon: keyof typeof messages) {
    current = icon;
    for (const toast of [original, html]) {
      toast.show(messages[icon], { icon, duration: timed.checked ? 2.6 : 0, dismissible: false });
    }
    loop.wake();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-icon]').forEach(button => {
    button.onclick = () => show(button.dataset.icon as keyof typeof messages);
  });
  document.querySelector<HTMLButtonElement>('#dismiss')!.onclick = () => {
    original.dismiss();
    html.dismiss();
    loop.wake();
  };
  timed.onchange = () => show(current);
  preference.onchange = () => { motion.checked = preference.matches; updateMotion(); };
  function updateMotion() {
    theme.reduceMotion = motion.checked;
    loop.wake();
  }
  motion.onchange = updateMotion;
  contrast.onchange = transparency.onchange = () => { syncAppearance(); loop.wake(); };
  photo.onload = resize;
  photo.onerror = () => { picker.rows[0]!.disabled = true; picker.rows[1]!.click(); };
  new ResizeObserver(resize).observe(reference);
  window.addEventListener('resize', resize);
  resize();
  show(current);
  document.querySelector('#backend')!.textContent = [left, right].map(r => 'device' in r ? 'WebGPU' : 'WebGL2').join(' / ');
  document.querySelector('fieldset')!.disabled = false;
}

start().catch(error => {
  document.querySelector('#error')!.textContent = 'The comparison requires WebGPU or WebGL2. Check browser hardware acceleration.';
  console.error(error);
});

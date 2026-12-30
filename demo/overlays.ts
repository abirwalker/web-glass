import { Corner, Material } from '../src/index.ts';
import {
  Alert,
  darkGlassStyleThemes,
  darkGlassTheme,
  Lenses,
  Toast,
  type GlassStyle,
} from '../src/dom.ts';

const themeStyle = document.createElement('style');
themeStyle.textContent =
  `.wg-dark { ${darkGlassTheme} }\n`
  + `.wg-dark[data-wg-style="clear"] { ${darkGlassStyleThemes.clear} }\n`
  + `.wg-dark[data-wg-style="frosted"] { ${darkGlassStyleThemes.frosted} }\n`;
document.head.append(themeStyle);

const stage = document.querySelector<HTMLElement>('#stage')!;
const art = document.querySelector<HTMLCanvasElement>('#art')!;
const ctx = art.getContext('2d')!;
const panel = document.querySelector<HTMLElement>('#panel')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;
const backdropSelect = document.querySelector<HTMLSelectElement>('#backdrop')!;
const placementSelect = document.querySelector<HTMLSelectElement>('#placement')!;
const blurOnlyInput = document.querySelector<HTMLInputElement>('#blur-only')!;
const styleButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-style]'));

const photo = new Image();
photo.src = new URL('photo.jpg', document.baseURI).href;
photo.onload = () => drawBackdrop();

const lenses = new Lenses();
let style: GlassStyle = 'regular';
let toast = makeToast();
let lastOutcome = '';

function makeToast() {
  const next = new Toast({
    placement: placementSelect.value as 'top' | 'bottom',
    duration: 2.8,
    blurOnly: blurOnlyInput.checked,
  });
  stage.append(next.element);
  return next;
}

function drawBackdrop() {
  const w = Math.max(1, Math.round(stage.clientWidth * devicePixelRatio));
  const h = Math.max(1, Math.round(stage.clientHeight * devicePixelRatio));
  if (art.width !== w) art.width = w;
  if (art.height !== h) art.height = h;
  const mode = backdropSelect.value;
  if (mode === 'photo' && photo.complete && photo.naturalWidth > 0) {
    const scale = Math.max(w / photo.naturalWidth, h / photo.naturalHeight);
    const dw = photo.naturalWidth * scale;
    const dh = photo.naturalHeight * scale;
    ctx.drawImage(photo, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return;
  }
  if (mode === 'stripes') {
    const bands = 14;
    const bandW = w / bands;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#f0f1f4' : '#1b1d24';
      ctx.fillRect(i * bandW, 0, Math.ceil(bandW), h);
    }
    ctx.fillStyle = '#ff6b4a';
    ctx.fillRect(0, h * 0.44, w, h * 0.12);
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#182436');
  grad.addColorStop(0.5, '#3b4a5e');
  grad.addColorStop(1, '#1e2026');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  const orbs: readonly [number, number, number, string][] = [
    [0.24, 0.3, 0.24, '#f0a25a'],
    [0.78, 0.32, 0.22, '#6ec5b8'],
    [0.52, 0.78, 0.26, '#e2766b'],
  ];
  for (const [cx, cy, r, color] of orbs) {
    const g = ctx.createRadialGradient(w * cx, h * cy, 0, w * cx, h * cy, h * r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

function updatePanelLens() {
  if (blurOnlyInput.checked) {
    panel.style.removeProperty('--demo-lens');
    lenses.sweep();
    return;
  }
  const mat = style === 'clear' ? Material.CLEAR : Material.THICK;
  const url = lenses.lens(panel.offsetWidth, panel.offsetHeight, Corner.radius(24), mat);
  if (url) panel.style.setProperty('--demo-lens', url);
  else panel.style.removeProperty('--demo-lens');
  lenses.sweep();
}

function updateStatus() {
  const name = style[0]!.toUpperCase() + style.slice(1);
  const mode = blurOnlyInput.checked ? 'Blur only' : 'SVG lenses';
  status.textContent = lastOutcome ? `${name} · ${mode} · ${lastOutcome}` : `${name} · ${mode}`;
}

function applyStyle(next: GlassStyle) {
  style = next;
  stage.dataset.wgStyle = style;
  for (const button of styleButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.style === style));
  }
  updatePanelLens();
  updateStatus();
}

for (const button of styleButtons) {
  button.addEventListener('click', () => applyStyle(button.dataset.style as GlassStyle));
}

backdropSelect.addEventListener('change', drawBackdrop);
placementSelect.addEventListener('change', () => {
  toast.dispose();
  toast = makeToast();
});
blurOnlyInput.addEventListener('change', () => {
  toast.blurOnly = blurOnlyInput.checked;
  updatePanelLens();
  updateStatus();
});

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-toast]')) {
  button.addEventListener('click', () => {
    const kind = button.dataset.toast as 'Check' | 'Info' | 'Warning';
    const message = button.dataset.msg ?? 'Notification';
    toast.show(message, kind);
    lastOutcome = `Toast: ${message}`;
    updateStatus();
  });
}

document.querySelector<HTMLButtonElement>('#open-notice')!.addEventListener('click', async () => {
  const alert = new Alert({
    icon: 'Info',
    title: 'Ready to publish',
    message: 'All unit, package, and visual checks passed for @abirwalker/web-glass 0.2.2.',
    blurOnly: blurOnlyInput.checked,
    actions: [{ label: 'OK', kind: 'default' }],
  });
  const choice = await alert.open(stage);
  lastOutcome = choice === 0 ? 'Notice acknowledged' : 'Notice dismissed';
  updateStatus();
});

document.querySelector<HTMLButtonElement>('#open-delete')!.addEventListener('click', async () => {
  const alert = new Alert({
    icon: 'Warning',
    title: 'Remove lyrics file?',
    message: 'Remove “Afterglow.lrc” from this track? This can’t be undone.',
    blurOnly: blurOnlyInput.checked,
    actions: [
      { label: 'Cancel', kind: 'cancel' },
      { label: 'Remove', kind: 'destructive' },
    ],
  });
  const choice = await alert.open(stage);
  if (choice === 1) {
    toast.show('Lyrics file removed', 'Check');
    lastOutcome = 'Confirmed removal';
  } else {
    lastOutcome = 'Cancelled removal';
  }
  updateStatus();
});

new ResizeObserver(() => {
  drawBackdrop();
  updatePanelLens();
}).observe(stage);

drawBackdrop();
applyStyle('regular');
document.querySelector('main')!.inert = false;

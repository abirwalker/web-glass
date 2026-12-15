// Glass on WebGPU over a moving 2D canvas backdrop: a thick panel to drag, a regular toolbar, a
// clear button, two drops that fuse, and sliders, a switch and a segmented control whose thumbs
// lift into lenses.
import { SpringRect, Tuning } from '../src/animation.ts';
import type { Color } from '../src/color.ts';
import { Rect, rect, vec2, type Vec2 } from '../src/geometry.ts';
import { Corner, Glass, glassShape, Material } from '../src/material.ts';
import { PaintList } from '../src/gpu/paint-list.ts';
import { Renderer } from '../src/gpu/renderer.ts';
import { Surface, Theme } from '../src/theme.ts';
import { Slider, type SliderFrame } from '../src/widgets/slider.ts';
import { Switch, type SwitchFrame } from '../src/widgets/switch.ts';
import { Segmented, type SegmentedFrame } from '../src/widgets/segmented.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#glass')!;
const backdrop = document.createElement('canvas');
const paint = backdrop.getContext('2d')!;

function fail(message: string) {
  const box = document.querySelector<HTMLElement>('#error')!;
  box.textContent = message;
  box.style.display = 'grid';
}

let renderer: Renderer;
try {
  renderer = await Renderer.create(canvas);
} catch (error) {
  fail(`${(error as Error).message} The glass demo needs Chrome or Edge with WebGPU.`);
  throw error;
}
renderer.device.addEventListener('uncapturederror', event => {
  const { error } = event as GPUUncapturedErrorEvent;
  console.error(error.message);
  fail(`WebGPU error: ${error.message}`);
});

let width = 0;
let height = 0;
let ppp = 1;
function resize() {
  ppp = devicePixelRatio;
  width = innerWidth;
  height = innerHeight;
  canvas.width = backdrop.width = Math.round(width * ppp);
  canvas.height = backdrop.height = Math.round(height * ppp);
}
addEventListener('resize', resize);
resize();

const theme = new Theme();
const surface = Surface.content(false);
const tint = new Slider(theme.glassTint);
const scenes = new Slider(1, { min: 1, max: 4, step: 1 });
const sliders = [tint, scenes];
const animate = new Switch(true);
const measureLabel = (label: string, size: number) => {
  paint.font = `600 ${size}px system-ui, sans-serif`;
  return paint.measureText(label).width;
};
const PANELS = [Material.THICK, Material.REGULAR, Material.CLEAR];
const panelKind = new Segmented(['Thick', 'Regular', 'Clear'], 0, measureLabel);
let active: { nudge(direction: 1 | -1): void } = tint;
addEventListener('keydown', event => {
  if (event.key >= '1' && event.key <= '4') scenes.value = Number(event.key);
  if (event.key.toLowerCase() === 'm') animate.toggle();
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    active.nudge(event.key === 'ArrowRight' ? 1 : -1);
    event.preventDefault();
  }
});

// Backdrops with sharp edges, fine text and strong color, so the bend, blur and rim read clearly.
function drawBackdrop(t: number) {
  const p = paint;
  p.setTransform(ppp, 0, 0, ppp, 0, 0);
  const scene = scenes.value;
  if (scene === 1) {
    const g = p.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, '#ff9a3c');
    g.addColorStop(0.5, '#ff3d77');
    g.addColorStop(1, '#3a7bff');
    p.fillStyle = g;
    p.fillRect(0, 0, width, height);
    for (let i = 0; i < 7; i++) {
      const x = width * (0.5 + 0.42 * Math.sin(t * 0.3 + i * 1.7));
      const y = height * (0.5 + 0.38 * Math.cos(t * 0.23 + i * 2.3));
      p.fillStyle = ['#ffe14d', '#29d3c2', '#ffffff', '#7a3cff', '#ff7a1a', '#00b3ff', '#ff4fd8'][i]!;
      p.beginPath();
      p.arc(x, y, 60 + 30 * Math.sin(t + i), 0, Math.PI * 2);
      p.fill();
    }
  } else if (scene === 2) {
    p.fillStyle = '#fafafa';
    p.fillRect(0, 0, width, height);
    const shift = (t * 40) % 48;
    for (let x = -48; x < width + 48; x += 48) {
      p.fillStyle = '#111';
      p.fillRect(x + shift, 0, 18, height);
    }
  } else if (scene === 3) {
    p.fillStyle = '#f4efe6';
    p.fillRect(0, 0, width, height);
    p.fillStyle = '#1b1b1b';
    p.font = '600 22px Georgia, serif';
    const lines = ['The surface is flat in the middle and curves down near its outline.',
      'Light passing through the curved part bends towards the middle,',
      'so the edge shows the backdrop from further inside.'];
    const offset = (t * 30) % 40;
    for (let y = -40, i = 0; y < height + 40; y += 40, i++) p.fillText(lines[i % lines.length]!, 24, y + offset);
  } else {
    const cells = 9;
    const size = Math.max(width, height) / cells;
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        p.fillStyle = `hsl(${(i * 40 + j * 13 + t * 20) % 360} 80% ${45 + 15 * Math.sin(t + i + j)}%)`;
        p.fillRect(i * size, j * size, size, size);
      }
    }
  }
}

// The thick panel follows a drag on a spring, so it moves like rust-glass's windows.
const panel = new SpringRect(rect(80, 90, 340, 220));
let panelTarget = rect(80, 90, 340, 220);
let drag: Vec2 | null = null;

// A light card with the sliders, drawn into the backdrop like any app content under glass.
const CARD_WIDTH = 340;
const card = () => rect(460, 90, CARD_WIDTH, 302);
const sliderBox = (i: number) => {
  const c = card();
  return Rect.fromMinSize(vec2(c.min.x + 24, c.min.y + 44 + i * 74), vec2(c.width() - 48, Slider.height(theme)));
};

const switchTrack = () => {
  const c = card();
  const size = Switch.size();
  return Rect.fromMinSize(vec2(c.max.x - 24 - size.x, c.min.y + 172), size);
};

const segmentedBox = () => {
  const c = card();
  return Rect.fromMinSize(vec2(c.min.x + 24, c.min.y + 244), vec2(c.width() - 48, panelKind.size().y));
};

canvas.addEventListener('pointerdown', event => {
  const at = vec2(event.clientX, event.clientY);
  const hit = sliders.findIndex((_, i) => sliderBox(i).expand(8).contains(at));
  if (segmentedBox().expand(4).contains(at)) {
    active = panelKind;
    panelKind.press(at.x);
  } else if (switchTrack().expand(8).contains(at)) {
    animate.press(at.x);
  } else if (hit >= 0) {
    const slider = sliders[hit]!;
    active = slider;
    slider.press(at.x);
  } else if (panel.rect().contains(at)) {
    drag = at.sub(panelTarget.min);
  } else {
    return;
  }
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  const at = vec2(event.clientX, event.clientY);
  for (const s of sliders) if (s.isHeld()) s.drag(at.x);
  if (animate.isHeld()) animate.drag(at.x);
  if (panelKind.isHeld()) panelKind.drag(at.x);
  if (drag) panelTarget = Rect.fromMinSize(at.sub(drag), panelTarget.size());
});
const release = (event: PointerEvent) => {
  drag = null;
  for (const s of sliders) s.release();
  animate.release(event.clientX);
  panelKind.release(event.clientX);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

const css = (c: Color) => `rgb(${c.r * 255} ${c.g * 255} ${c.b * 255} / ${c.a})`;
function capsule(r: Rect, color: Color) {
  paint.fillStyle = css(color);
  paint.beginPath();
  paint.roundRect(r.min.x, r.min.y, r.width(), r.height(), Math.min(r.width(), r.height()) / 2);
  paint.fill();
}
function drawCard(frames: SliderFrame[], toggle: SwitchFrame, kind: SegmentedFrame) {
  const c = card();
  const p = paint;
  p.fillStyle = 'rgb(250 250 252 / 94%)';
  p.beginPath();
  p.roundRect(c.min.x, c.min.y, c.width(), c.height(), 22);
  p.fill();
  const labels: [string, string][] = [
    ['Glass tint', `${Math.round(tint.value * 100)}%`],
    ['Backdrop', `${scenes.value} of 4`],
  ];
  labels.forEach(([name, value], i) => {
    const box = sliderBox(i);
    p.font = '600 14px system-ui, sans-serif';
    p.fillStyle = '#1b1b1f';
    p.textAlign = 'left';
    p.fillText(name, box.min.x, box.min.y - 6);
    p.font = '400 14px system-ui, sans-serif';
    p.fillStyle = '#56565c';
    p.textAlign = 'right';
    p.fillText(value, box.max.x, box.min.y - 6);
  });
  p.textAlign = 'left';
  p.font = '600 14px system-ui, sans-serif';
  p.fillStyle = '#1b1b1f';
  p.textBaseline = 'middle';
  p.fillText('Animate backdrop', c.min.x + 24, toggle.track.center().y);
  p.textBaseline = 'alphabetic';
  p.textBaseline = 'alphabetic';
  p.font = '600 14px system-ui, sans-serif';
  p.fillStyle = '#1b1b1f';
  p.fillText('Panel', c.min.x + 24, kind.track.min.y - 6);
  drawSegmented(kind);
}

// The quiet labels show outside the thumb, the loud ones inside it over the face, so the lens bends
// the chosen label as it moves.
function drawSegmented(f: SegmentedFrame) {
  const p = paint;
  const t = f.thumb;
  const r = Math.min(t.width(), t.height()) / 2;
  capsule(f.track, f.trackColor);
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  p.save();
  p.beginPath();
  p.rect(f.track.min.x - 40, f.track.min.y - 40, f.track.width() + 80, f.track.height() + 80);
  p.roundRect(t.min.x, t.min.y, t.width(), t.height(), r);
  p.clip('evenodd');
  p.font = `500 ${f.fontSize}px system-ui, sans-serif`;
  p.fillStyle = css(f.quietColor);
  f.cells.forEach((cell, i) => p.fillText(panelKind.labels[i]!, cell.center().x, cell.center().y));
  p.restore();
  capsule(t, f.faceColor);
  p.save();
  p.beginPath();
  p.roundRect(t.min.x, t.min.y, t.width(), t.height(), r);
  p.clip();
  p.font = `600 ${f.fontSize}px system-ui, sans-serif`;
  p.fillStyle = css(f.loudColor);
  f.cells.forEach((cell, i) => {
    const c = cell.center();
    p.save();
    p.translate(c.x, c.y);
    p.scale(f.grow, f.grow);
    p.fillText(panelKind.labels[i]!, 0, 0);
    p.restore();
  });
  p.restore();
  p.textAlign = 'left';
  p.textBaseline = 'alphabetic';
}

const passInfo = document.querySelector<HTMLElement>('#passes')!;
let shownPasses = -1;
const drawing = new PaintList();
const settings = { ppp: 1, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };
let last = 0;
let clock = 0;
function frame(now: number) {
  const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
  last = now;
  const toggle = animate.frame(switchTrack(), theme, surface, dt, ppp);
  if (animate.on) clock += dt;
  drawBackdrop(clock);
  const frames = sliders.map((s, i) => s.frame(sliderBox(i), theme, surface, dt, ppp));
  theme.glassTint = tint.value;
  const kind = panelKind.frame(segmentedBox(), theme, surface, dt, ppp);
  drawCard(frames, toggle, kind);

  panel.step(panelTarget, Tuning.SMOOTH, Tuning.SMOOTH, dt);
  settings.ppp = ppp;
  settings.glassTint = theme.glassTint;
  drawing.begin(settings);
  const bar = Rect.fromCenterSize(vec2(width / 2, height - 70), vec2(Math.min(420, width - 40), 60));
  drawing.addGlass(Glass.of(bar, Corner.CAPSULE, Material.REGULAR));
  drawing.addGlass(Glass.of(Rect.fromCenterSize(vec2(width - 90, 90), vec2(72, 72)), Corner.CAPSULE, Material.CLEAR));
  // Two drops of one element fuse where they come close.
  const drops = vec2(width - 160, height / 2);
  const orbit = drops.add(vec2(Math.cos(clock * 0.9) * 90, Math.sin(clock * 0.9) * 40));
  drawing.addGlass(Glass.group([
    glassShape(Rect.fromCenterSize(drops, vec2(84, 84)), Corner.CAPSULE),
    glassShape(Rect.fromCenterSize(orbit, vec2(60, 60)), Corner.CAPSULE),
  ], Material.REGULAR).withFuse(28));
  // The tracks are shapes drawn by the GPU; each thumb's glass lies over its own track.
  for (const f of frames) {
    drawing.fill(f.track, Corner.CAPSULE, f.trackColor);
    drawing.fill(f.fill, Corner.CAPSULE, f.fillColor);
    for (const t of f.ticks) drawing.fill(t, Corner.CAPSULE, f.tickColor);
    drawing.addGlass(f.glass);
  }
  drawing.fill(toggle.track, Corner.CAPSULE, toggle.offColor);
  drawing.fill(toggle.track, Corner.CAPSULE, toggle.onColor);
  drawing.addGlass(toggle.glass);
  drawing.addGlass(kind.glass);
  // Last, so the panel lies on top and refracts everything it is dragged over.
  drawing.addGlass(Glass.of(panel.rect(), 28, PANELS[panelKind.selected]!));

  renderer.render(backdrop, drawing, { ppp });
  const passes = renderer.passes();
  if (passes !== shownPasses) {
    shownPasses = passes;
    passInfo.textContent = `Glass drawn in ${passes} ${passes === 1 ? 'pass' : 'passes'}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

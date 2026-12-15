// Glass on WebGPU over a moving 2D canvas backdrop: a thick panel to drag, a regular toolbar, a
// clear button, two drops that fuse, and sliders, a switch and a segmented control whose thumbs
// lift into lenses.
import { SpringRect, Tuning } from '../src/animation.ts';
import { Color } from '../src/color.ts';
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
const measureLabel = (label: string, size: number) => renderer.text.layout(label, { size, weight: 600 }).width;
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

// A light card with the controls, drawn by web-glass between the glass like any app content.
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

const TEXT = Color.hex(0x1b1b1f);
const VALUE = Color.hex(0x56565c);
const label = (text: string, weight = 600) => renderer.text.layout(text, { size: 14, weight });
// Text whose baseline is at `baseline`, starting at `x` or ending there with `alignEnd`.
function caption(d: PaintList, text: string, x: number, baseline: number, color = TEXT, weight = 600, alignEnd = false) {
  const l = label(text, weight);
  d.text(vec2(alignEnd ? x - l.width : x, baseline - l.ascent), l, color);
}

function drawCard(d: PaintList, frames: SliderFrame[], toggle: SwitchFrame, kind: SegmentedFrame) {
  const c = card();
  d.fill(c, 22, Color.rgba(250 / 255, 250 / 255, 252 / 255, 0.94));
  const values = [`${Math.round(tint.value * 100)}%`, `${scenes.value} of 4`];
  ['Glass tint', 'Backdrop'].forEach((name, i) => {
    const box = sliderBox(i);
    caption(d, name, box.min.x, box.min.y - 6);
    caption(d, values[i]!, box.max.x, box.min.y - 6, VALUE, 400, true);
  });
  // The tracks are shapes drawn by the GPU; each thumb's glass lies over its own track.
  for (const f of frames) {
    d.fill(f.track, Corner.CAPSULE, f.trackColor);
    d.fill(f.fill, Corner.CAPSULE, f.fillColor);
    for (const t of f.ticks) d.fill(t, Corner.CAPSULE, f.tickColor);
    d.addGlass(f.glass);
  }
  const name = label('Animate backdrop');
  d.text(vec2(c.min.x + 24, toggle.track.center().y - name.height / 2), name, TEXT);
  d.fill(toggle.track, Corner.CAPSULE, toggle.offColor);
  d.fill(toggle.track, Corner.CAPSULE, toggle.onColor);
  d.addGlass(toggle.glass);
  caption(d, 'Panel', c.min.x + 24, kind.track.min.y - 6);
  drawSegmented(d, kind);
}

// The quiet labels show outside the thumb, the loud ones inside it over the face, so the lens bends
// the chosen label as it moves.
function drawSegmented(d: PaintList, f: SegmentedFrame) {
  d.fill(f.track, Corner.CAPSULE, f.trackColor);
  const labels = panelKind.labels;
  d.withMask(d.addMask(f.thumb, Corner.CAPSULE, true), () => {
    f.cells.forEach((cell, i) => d.textCentered(cell, renderer.text.layout(labels[i]!, { size: f.fontSize, weight: 500 }), f.quietColor));
  });
  d.fill(f.thumb, Corner.CAPSULE, f.faceColor);
  d.withMask(d.addMask(f.thumb, Corner.CAPSULE), () => {
    f.cells.forEach((cell, i) => d.textCentered(cell, renderer.text.layout(labels[i]!, { size: f.fontSize, weight: 600 }), f.loudColor, f.grow));
  });
  d.addGlass(f.glass);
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

  panel.step(panelTarget, Tuning.SMOOTH, Tuning.SMOOTH, dt);
  settings.ppp = ppp;
  settings.glassTint = theme.glassTint;
  drawing.begin(settings);
  drawing.glyphs = renderer.text;
  // The card is page content: first, so the glass around it lies on top.
  drawCard(drawing, frames, toggle, kind);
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

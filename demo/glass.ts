// Glass on WebGPU over a moving 2D canvas backdrop: a thick panel to drag, a regular toolbar, a
// clear button, a lens that follows the pointer and two drops that fuse.
import { Spring2d, SpringRect, Tuning } from '../src/animation.ts';
import { Rect, rect, vec2, type Vec2 } from '../src/geometry.ts';
import { Corner, Glass, glassShape, Material } from '../src/material.ts';
import { GlassList } from '../src/gpu/glass-list.ts';
import { Renderer } from '../src/gpu/renderer.ts';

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

let scene = 1;
let moving = true;
addEventListener('keydown', event => {
  if (event.key >= '1' && event.key <= '4') scene = Number(event.key);
  if (event.key.toLowerCase() === 'm') moving = !moving;
});

// Backdrops with sharp edges, fine text and strong color, so the bend, blur and rim read clearly.
function drawBackdrop(t: number) {
  const p = paint;
  p.setTransform(ppp, 0, 0, ppp, 0, 0);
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
const lens = new Spring2d();
let pointer = vec2(innerWidth * 0.7, innerHeight * 0.45);
canvas.addEventListener('pointerdown', event => {
  const at = vec2(event.clientX, event.clientY);
  if (panel.rect().contains(at)) {
    drag = at.sub(panelTarget.min);
    canvas.setPointerCapture(event.pointerId);
  }
});
canvas.addEventListener('pointermove', event => {
  pointer = vec2(event.clientX, event.clientY);
  if (drag) panelTarget = Rect.fromMinSize(pointer.sub(drag), panelTarget.size());
});
canvas.addEventListener('pointerup', () => { drag = null; });

const list = new GlassList();
const settings = { ppp: 1, glassTint: 0.35, reduceTransparency: false, increaseContrast: false };
let last = 0;
let clock = 0;
function frame(now: number) {
  const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
  last = now;
  if (moving) clock += dt;
  drawBackdrop(clock);

  panel.step(panelTarget, Tuning.SMOOTH, Tuning.SMOOTH, dt);
  lens.step(pointer, Tuning.PRESS, dt);
  settings.ppp = ppp;
  list.clear();
  list.add(Glass.of(panel.rect(), 28, Material.THICK), settings);
  const bar = Rect.fromCenterSize(vec2(width / 2, height - 70), vec2(Math.min(420, width - 40), 60));
  list.add(Glass.of(bar, Corner.CAPSULE, Material.REGULAR), settings);
  list.add(Glass.of(Rect.fromCenterSize(vec2(width - 90, 90), vec2(72, 72)), Corner.CAPSULE, Material.CLEAR), settings);
  // Two drops of one element fuse where they come close.
  const drops = vec2(width - 160, height / 2);
  const orbit = drops.add(vec2(Math.cos(clock * 0.9) * 90, Math.sin(clock * 0.9) * 40));
  list.add(Glass.group([
    glassShape(Rect.fromCenterSize(drops, vec2(84, 84)), Corner.CAPSULE),
    glassShape(Rect.fromCenterSize(orbit, vec2(60, 60)), Corner.CAPSULE),
  ], Material.REGULAR).withFuse(28), settings);
  // The lens a slider thumb lifts into, at rust-glass's lifted size.
  list.add(Glass.of(Rect.fromCenterSize(lens.value(), vec2(52, 35)), Corner.CAPSULE, Material.LENS), settings);

  renderer.render(backdrop, list, { ppp });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

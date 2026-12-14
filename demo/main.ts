// What the port can show before the WebGPU renderer exists: rust-glass's continuous corners, its
// springs and its system colors, drawn with the plain 2D canvas.
import { Spring2d, Tuning } from '../src/animation.ts';
import { Color } from '../src/color.ts';
import { vec2, type Vec2 } from '../src/geometry.ts';
import { Corner } from '../src/material.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#demo')!;
const ctx = canvas.getContext('2d')!;
let width = 0;
let height = 0;

function resize() {
  const ppp = devicePixelRatio;
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = Math.round(width * ppp);
  canvas.height = Math.round(height * ppp);
  ctx.setTransform(ppp, 0, 0, ppp, 0, 0);
}
addEventListener('resize', resize);
resize();

const css = (c: Color) => `rgb(${c.r * 255} ${c.g * 255} ${c.b * 255} / ${c.a})`;

// The outline of a rectangle with superellipse corners, as rust-glass's shaders draw it.
function roundedPath(x: number, y: number, w: number, h: number, corner: Corner) {
  const [r, n] = Corner.resolve(corner, vec2(w, h));
  const rx = Math.min(r.x, w / 2);
  const ry = Math.min(r.y, h / 2);
  const steps = 24;
  const centers: [number, number, number, number][] = [
    [x + w - rx, y + ry, 1, -1],
    [x + w - rx, y + h - ry, 1, 1],
    [x + rx, y + h - ry, -1, 1],
    [x + rx, y + ry, -1, -1],
  ];
  ctx.beginPath();
  centers.forEach(([cx, cy, sx, sy], quarter) => {
    for (let i = 0; i <= steps; i++) {
      // Each quarter runs from one straight edge to the next, clockwise.
      const t = ((quarter % 2 === 0 ? steps - i : i) / steps) * (Math.PI / 2);
      const ax = Math.pow(Math.cos(t), 2 / n) * rx;
      const ay = Math.pow(Math.sin(t), 2 / n) * ry;
      const px = cx + sx * ax;
      const py = cy + sy * ay;
      if (quarter === 0 && i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  });
  ctx.closePath();
}

function circularPath(x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function label(text: string, x: number, y: number, color = '#555', size = 12, weight = 400) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.fillText(text, x, y);
}

function drawCorners(top: number) {
  label('Continuous corners (Corner.resolve), filled, against plain circular corners in red', 32, top, '#0a0a0a', 15, 600);
  const shapes: [string, number, number, Corner, number | null][] = [
    ['radius 16', 140, 96, Corner.radius(16), 16],
    ['radius 28', 140, 96, Corner.radius(28), 28],
    ['capsule, long', 220, 56, Corner.CAPSULE, 28],
    ['capsule, square', 72, 72, Corner.CAPSULE, 36],
  ];
  let x = 32;
  for (const [name, w, h, corner, circle] of shapes) {
    const y = top + 20;
    roundedPath(x, y, w, h, corner);
    ctx.fillStyle = '#dcdce4';
    ctx.fill();
    if (circle !== null) {
      circularPath(x, y, w, h, circle);
      ctx.strokeStyle = 'rgb(255 59 48 / 70%)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const [r, n] = Corner.resolve(corner, vec2(w, h));
    label(name, x, y + h + 18, '#0a0a0a', 12, 600);
    label(`radius ${r.x.toFixed(1)} × ${r.y.toFixed(1)}, power ${n.toFixed(2)}`, x, y + h + 34);
    x += w + 40;
  }
}

const tunings: [string, Tuning, Color][] = [
  ['SNAP', Tuning.SNAP, Color.BLUE],
  ['SMOOTH', Tuning.SMOOTH, Color.GREEN],
  ['PRESS', Tuning.PRESS, Color.ORANGE],
  ['BOUNCY', Tuning.BOUNCY, Color.PINK],
];
const springs = tunings.map(() => new Spring2d());
let pointer: Vec2 = vec2(width / 2, 420);
addEventListener('pointermove', event => { pointer = vec2(event.clientX, event.clientY); });
addEventListener('pointerdown', event => { pointer = vec2(event.clientX, event.clientY); });

function drawSprings(top: number, dt: number) {
  label('Springs (Spring2d): each dot follows the pointer with one of the four tunings', 32, top, '#0a0a0a', 15, 600);
  label('Move or click anywhere. BOUNCY and PRESS overshoot; SNAP and SMOOTH do not.', 32, top + 18);
  tunings.forEach(([name, t, color], i) => {
    const spring = springs[i]!;
    // Each dot sits on its own row, so their timing reads side by side.
    const target = vec2(pointer.x, top + 60 + i * 44);
    spring.step(target, t, dt);
    const p = spring.value();
    ctx.fillStyle = css(color.alpha(0.18));
    ctx.fillRect(32, target.y - 1, width - 64, 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = css(color);
    ctx.fill();
    label(`${name}  response ${t.response}s, damping ${t.damping}`, 32, target.y - 10, css(color), 12, 600);
  });
}

function drawColors(top: number) {
  label('System colors (Color), with their hex and HSV round trip', 32, top, '#0a0a0a', 15, 600);
  const palette: [string, Color][] = [
    ['BLUE', Color.BLUE], ['GREEN', Color.GREEN], ['RED', Color.RED], ['ORANGE', Color.ORANGE], ['YELLOW', Color.YELLOW],
    ['PINK', Color.PINK], ['PURPLE', Color.PURPLE], ['TEAL', Color.TEAL], ['INDIGO', Color.INDIGO],
  ];
  palette.forEach(([name, color], i) => {
    const x = 32 + i * 104;
    const y = top + 16;
    roundedPath(x, y, 88, 56, Corner.radius(14));
    ctx.fillStyle = css(color);
    ctx.fill();
    const [h, s, v] = color.toHsv();
    const back = Color.fromHsv(h, s, v).toHex() === color.toHex() ? 'round trip ok' : 'round trip off';
    label(name, x, y + 74, '#0a0a0a', 12, 600);
    label(`#${color.toHex().toString(16).padStart(6, '0')}`, x, y + 90);
    label(back, x, y + 106);
  });
}

let last = 0;
function frame(now: number) {
  const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
  last = now;
  ctx.clearRect(0, 0, width, height);
  label('web-glass on a 2D canvas: corners, springs and colors. The glass is at /demo/glass.html.', 32, 36, '#0a0a0a', 18, 700);
  drawCorners(76);
  drawSprings(270, dt);
  drawColors(500);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

import { backdrop } from './controls.ts';
import { Button, Context, createRenderer, listen, rect, runFrames, Theme, Ui, vec2 } from '../src/index.ts';
import { createGlassLayer } from '../src/dom.ts';


const canvas = document.querySelector<HTMLCanvasElement>('#original')!;
const art = document.querySelector<HTMLCanvasElement>('#art')!;
const container = document.querySelector<HTMLElement>('#dom')!;
let mode='Glow';
const output = document.querySelector('output')!;
const backend = new URLSearchParams(location.search).get('backend') === 'webgl2' ? 'webgl2' : 'auto';
const renderer = await createRenderer(canvas, backend).catch(error => {
  output.textContent = 'The canvas comparison needs WebGPU or WebGL2. Try the HTML controls demo instead.';

  throw error;
});
const theme = new Theme();

const ctx = new Context(theme);
ctx.glyphs = renderer.text;
listen(canvas, ctx);
const layer = createGlassLayer({ container, backdrop: art, backend, zIndex: 1 });
const buttons = [
  new Button('Glow', { icon: 'Photo', minWidth: 122 }),
  new Button('Pause', { kind: 'prominent', icon: 'Pause' }),
  new Button('Reset panels', { kind: 'clear', icon: 'Window' }),
  new Button('Sheet', { kind: 'clear', icon: 'Layers' }),
  new Button('Shortcuts', { kind: 'clear', icon: 'Info' }),
  new Button('Done', { kind: 'prominent' }),
];

const controls = buttons.map(button => {
  const el = document.createElement('button');
  const size = button.measure(theme, (label, size) => renderer.text.layout(label, { size, weight: 600 }).width);
  el.style.width = size.x + 'px';
  el.style.height = size.y + 'px';
  container.append(el);
  layer.attachButton(el,new Button(button.label,{icon:button.icon ?? undefined,kind:button.kind,minWidth:button.minWidth}));
  el.onclick = () => output.textContent = 'DOM · ' + button.label;
  return { button, el };
});

const photo = new Image();
photo.src = 'photo.jpg';
const brush = art.getContext('2d')!;
function draw() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  const scale = devicePixelRatio;
  canvas.style.height = h + 'px';
  canvas.width = art.width = Math.round(w * scale);
  canvas.height = art.height = Math.round(h * scale);
  brush.scale(scale, scale);
  const gradient = brush.createLinearGradient(0, h, w, 0);
  gradient.addColorStop(0, '#819afb');
  gradient.addColorStop(.52, '#f8b9de');
  gradient.addColorStop(1, '#ffbd74');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, w, h);
  if (mode === 'Photo' && photo.naturalWidth) {
    const k = Math.max(w / photo.width, h / photo.height);
    brush.drawImage(photo, (w - photo.width*k)/2, (h - photo.height*k)/2, photo.width*k, photo.height*k);
  } else if (mode === 'Stripes') {
    brush.transform(1, 0, -.55, 1, 0, 0);
    brush.fillStyle = '#fff9';
    for (let i = 0; i < w+h; i += 38) brush.fillRect(i, 0, 13, h);
  } else {
    for (const [x,y,r,color] of [[.08,.9,.17,'#86eadf'],[.42,-.22,.19,'#a089ff'],[.72,1.25,.18,'#ff847d'],[1,.12,.1,'#ffe999']] as const) {
      brush.beginPath();
      brush.arc(x*w, y*h, w*r, 0, Math.PI*2);
      brush.fillStyle = color;
      brush.fill();
    }
  }
  layer.invalidate();
  loop.wake();
}

const loop = runFrames(ctx, renderer, now => {
  const host = container.getBoundingClientRect();
  ctx.begin(vec2(host.width, host.height), devicePixelRatio, now / 1000);
  for (const { button, el } of controls) {
    const b = el.getBoundingClientRect();
    const ui = new Ui(ctx, rect(b.x-host.x, b.y-host.y, b.width, b.height), button.label);
    if (ui.button(button)) output.textContent = 'Canvas · ' + button.label;
  }
  ctx.end();
  renderer.render(art, ctx.paint, { ppp: devicePixelRatio });
});
await backdrop(['Glow','Photo','Stripes'], value=>{ mode=value; draw(); });
photo.onload = draw;
new ResizeObserver(draw).observe(container);
draw();
await layer.ready;
document.querySelector('small')!.textContent = 'Canvas · ' + ('device' in renderer ? 'webgpu' : 'webgl2') + ' / DOM · ' + layer.mode;

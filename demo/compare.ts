import { Button, Color, Context, createRenderer, rect, runFrames, Theme, Ui, vec2 } from '../src/index.ts';

import { createGlassLayer } from '../src/dom.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
const art = document.querySelector<HTMLCanvasElement>('#art')!;
const panel = document.querySelector<HTMLElement>('#panel')!;
const output = document.querySelector('output')!;
const backend = new URLSearchParams(location.search).get('backend') === 'webgl2' ? 'webgl2' : 'auto';
const theme = new Theme();
const motion = matchMedia('(prefers-reduced-motion: reduce)');
theme.reduceMotion = motion.matches;
const ctx = new Context(theme);
const layer = createGlassLayer({container:panel, backdrop:art, backend});
const left = await createRenderer(canvas, backend).catch(() => null);
if (left) ctx.glyphs = left.text;
else output.textContent = 'Canvas requires WebGPU or WebGL2. The HTML buttons are still available.';
const brush = art.getContext('2d')!;
const photo = new Image();
let mode = 'Ribbon';
const samples = [
  new Button('Photos', {icon:'Photo', size:'large'}),
  new Button('Play', {kind:'prominent', icon:'Play', size:'large'}),
  new Button('Layers', {kind:'clear', icon:'Layers'}),
  new Button('Share', {icon:'Share'}),
  new Button('', {icon:'Heart', kind:'tinted', tint:new Color(.94,.11,.34,1), size:'large'}),
  new Button('Done', {icon:'Check',kind:'prominent'}),
];
const controls = samples.map((original,i) => {
  if (i%2 === 0) panel.append(Object.assign(document.createElement('div'), {className:'row'}));
  const button = new Button(original.label, {icon:original.icon!,kind:original.kind,size:original.size,tint:original.tint ?? undefined});
  const el = document.createElement('button');
  const label = button.label || button.icon!;
  if (!button.label) el.setAttribute('aria-label', label);
  el.type = 'button';
  panel.lastElementChild!.append(el);
  layer.attachButton(el,button);
  el.onclick = () => output.textContent = 'DOM · '+label;
  return {button,original,label,el};
});
function bounds(el: HTMLElement) {
  const b = el.getBoundingClientRect(), host = panel.getBoundingClientRect();
  return rect(b.left-host.left,b.top-host.top,b.width,b.height);
}
let drag: { id: number; host: HTMLElement } | undefined;
let key: { element: HTMLButtonElement; name: string } | undefined;
let canvasClick = false;
function point(host: HTMLElement, e: PointerEvent) {
  const box = host.getBoundingClientRect();
  return vec2(e.clientX-box.left,e.clientY-box.top);
}
function cancel() {
  drag = key = undefined;
  canvasClick = false;
  ctx.pointerCancel();
  for (const c of controls) {
    c.button.release(vec2(-1,-1));
    c.original.release(vec2(-1,-1));
  }
  layer.invalidate();
}
for (const {el} of controls) {
  el.onkeydown = e => {
    if (drag || key || e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
    key = {element:el,name:e.key};
    canvasClick = false;
    ctx.pointerDown(bounds(el).center());
  };
  el.onkeyup = e => {
    if (key?.element !== el || e.key !== key.name) return;
    key = undefined;
    ctx.pointerUp(bounds(el).center());
  };
  el.onblur = () => { if (key?.element === el) cancel(); };
}
for (const host of [canvas,panel]) {
  host.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || drag || key) return;
    drag = {id:e.pointerId,host};
    canvasClick = host === canvas;
    const p = point(host,e);
    ctx.pointerDown(p);
    if (host === canvas) {
      canvas.setPointerCapture(e.pointerId);
      for (const c of controls) if (bounds(c.el).contains(p)) c.button.press(p);
      layer.invalidate();
    }
  };
}
canvas.onpointermove = e => {
  if (!drag) canvas.style.cursor = controls.some(c=>bounds(c.el).contains(point(canvas,e)))?'pointer':'';
};
window.addEventListener('pointermove',e=>{
  if (!drag || drag.id !== e.pointerId) return;
  const p = point(drag.host,e);
  ctx.pointerMove(p);
  if (drag.host === canvas) {
    for (const c of controls) c.button.pointer(p);
    layer.invalidate();
  }
});
window.addEventListener('pointerup',e=>{
  if (!drag || drag.id !== e.pointerId || e.button !== 0 || !e.isPrimary) return;
  const p = point(drag.host,e);
  ctx.pointerUp(p);
  if (drag.host === canvas) {
    for (const c of controls) c.button.release(p);
    layer.invalidate();
  }
  drag = undefined;
});
window.addEventListener('pointercancel',e=>{if (drag?.id === e.pointerId) cancel();});
window.addEventListener('blur',cancel);
const loop = left && runFrames(ctx,left,now=>{
  const b = panel.getBoundingClientRect();
  ctx.begin(vec2(b.width,b.height),devicePixelRatio,now/1000);
  for (const {original,label,el} of controls) {
    const ui = new Ui(ctx,bounds(el),label);
    if (ui.button(original) && canvasClick) output.textContent = 'Canvas · '+label;
  }
  ctx.end();
  left.render(art,ctx.paint,{ppp:devicePixelRatio});
});
motion.addEventListener('change',()=>{
  theme.reduceMotion = motion.matches;
  loop?.wake();
});
function draw() {
  const {width:w,height:h} = panel.getBoundingClientRect();
  const d = devicePixelRatio;
  canvas.width = art.width = Math.round(w*d);
  canvas.height = art.height = Math.round(h*d);
  brush.scale(d,d);
  const gradient = brush.createLinearGradient(0,0,w,h);
  ['#64dcf4','#9391fc','#ffaaba','#ffcb73'].forEach((c,i)=>gradient.addColorStop(i/3,c));
  brush.fillStyle = gradient;
  brush.fillRect(0,0,w,h);
  if (mode==='Photo' && photo.naturalWidth) {
    const k = Math.max(w/photo.width,h/photo.height);
    brush.drawImage(photo,(w-photo.width*k)/2,(h-photo.height*k)/2,photo.width*k,photo.height*k);
  } else if (mode==='Stripes') {
    brush.transform(1,0,-.6,1,0,0);
    brush.fillStyle='#ffffffb0';
    for(let i=0;i<w+h;i+=32) brush.fillRect(i,0,12,h);
  } else {
    brush.scale(w/500,h/420);
    for(let i=0;i<32;i++){
      brush.beginPath();
      brush.moveTo(-50,40+i*10);
      brush.bezierCurveTo(175,-60+i*14,240,470-i*6,540,40+i*11);
      brush.strokeStyle='rgba(255,255,255,'+(.26+.24*Math.cos(i*.65))+')';
      brush.lineWidth=3;
      brush.stroke();
    }
  }
  layer.invalidate();
  loop?.wake();
}
for (const option of Array.from(document.querySelectorAll('nav button'))) option.addEventListener('click',()=>{
  mode=option.textContent!;
  for(const item of Array.from(document.querySelectorAll('nav button'))) item.setAttribute('aria-pressed',String(item===option));
  draw();
});
photo.onload=draw;
photo.src='photo.jpg';
new ResizeObserver(draw).observe(panel);
draw();
await layer.ready;
document.querySelector('small')!.textContent = 'Canvas · '+(left ? ('device' in left ? 'webgpu' : 'webgl2') : 'unavailable')+' / DOM · '+layer.mode;

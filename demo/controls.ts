import { Button, Context, createRenderer, rect, runFrames, Switch, Theme, Ui, vec2 } from '../src/index.ts';
import { createGlassLayer, DomCheckbox, DomSegmented, DomSelect, DomSwitch } from '../src/dom.ts';

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const requested = new URLSearchParams(location.search).get('backend');
const backend = requested === 'webgl2' || requested === 'webgpu' ? requested : 'auto';

function fallback(host: HTMLElement, labels: string[], change: (label:string)=>void) {
  const button = document.createElement('button');
  let index = 0;
  const label = document.createTextNode(labels[index]!);
  button.append(label);
  host.append(button);
  const layer = createGlassLayer({container:host, backend:'svg'});
  layer.attachButton(button);
  button.onclick = () => {
    index = (index+1)%labels.length;
    const value = labels[index]!;
    label.data = value;
    change(value);
  };
}

// Press and drag animation can extend beyond the resting hit targets.
const bleed = 20;

async function surface(slot: HTMLElement, height?: number) {
  slot.style.position = 'relative';
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;pointer-events:none;inset:-'+bleed+'px';
  if (height) host.style.height = (height+2*bleed)+'px';
  slot.style.isolation = 'isolate';
  slot.append(host);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;width:100%;height:100%';
  canvas.style.zIndex = '-1';
  host.prepend(canvas);
  const renderer = await createRenderer(canvas,backend,height !== undefined).catch(()=>null);
  if (!renderer) { host.remove(); return; }
  const theme = new Theme();
  theme.dark = true;
  const ctx = new Context(theme);
  ctx.glyphs = renderer.text;
  const art = document.createElement('canvas');
  const brush = art.getContext('2d')!;
  let draw: (ui: Ui) => void;
  const loop = runFrames(ctx, renderer, now => {
    const width = host.clientWidth;
    if (!width || !draw) return;
    const viewHeight = host.clientHeight;
    const w = Math.round(width*devicePixelRatio), h = Math.round(viewHeight*devicePixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = art.width = w;
      canvas.height = art.height = h;
      brush.fillStyle = getComputedStyle(document.body).backgroundColor;
      brush.fillRect(0,0,w,h);
    }
    theme.reduceMotion = motion.matches;
    ctx.begin(vec2(width,viewHeight),devicePixelRatio,now/1000);
    draw(new Ui(ctx,rect(bleed,bleed,width-2*bleed,viewHeight-2*bleed)));
    ctx.end();
    renderer.render(art,ctx.paint,{ppp:devicePixelRatio});
  });
  new ResizeObserver(loop.wake).observe(host);
  motion.addEventListener('change',loop.wake);
  return {host, wake:loop.wake, atlas:renderer.text, mount(render: typeof draw) { draw=render; loop.wake(); }};
}

export async function backdrop(names: string[], change: (name: string) => void) {
  const host = document.querySelector('nav')!;
  const s = await surface(host);
  if (!s) return fallback(host,names,change);
  const control = new DomSegmented(s.host,'Backdrop',names,(label,size)=>s.atlas.layout(label,{size,weight:600}).width,s.wake);
  host.style.width = 'min(100%,'+Math.ceil(control.size().x)+'px)';
  host.style.height = '54px';
  control.onchange = change;
  s.mount(ui => {
    ui.allocate(vec2(0,(54-control.size().y)/2));
    ui.spacing = 0;
    control.draw(ui);
  });
}

export async function rendererPicker(change: (value:string)=>void) {
  const host = document.querySelector<HTMLElement>('#backend')!;
  const modes = ['Automatic','WebGPU','WebGL2','SVG','CSS'];
  const s = await surface(host,240);
  if (!s) return fallback(host,['SVG','CSS'],value=>change(value.toLowerCase()));
  const select = new DomSelect(s.host,'Renderer',modes,s.wake);
  select.onchange = value => change(value === 'Automatic' ? 'auto' : value.toLowerCase());
  s.mount(ui => select.draw(ui));
}

export async function enableGlass(change: (value:boolean)=>void) {
  const host = document.querySelector<HTMLElement>('#enabled')!;
  const s = await surface(host);
  if (!s) return fallback(host,['Glass on','Glass off'],value=>change(value==='Glass on'));
  const check = new DomCheckbox(s.host,'Apply glass',s.wake,true);
  check.onchange = change;
  s.mount(ui=>check.draw(ui));
}

export async function toastControls() {
  const host = document.querySelector<HTMLElement>('#toggles')!;
  const size = Switch.size();
  const s = await surface(host);
  if (!s) throw Error('The toast comparison needs WebGPU or WebGL2.');
  const timed = new DomSwitch(s.host,'Auto-dismiss (2.6s)',s.wake);
  const reduce = new DomSwitch(s.host,'Reduce motion',s.wake,motion.matches);
  for (const [control,id] of [[timed,'timed'],[reduce,'motion']] as const) {
    control.element.id = id;
    const slot = host.querySelector<HTMLElement>('[data-for='+id+']')!;
    slot.style.width = size.x+'px';
    slot.style.height = size.y+'px';
  }
  s.mount(ui=>{
    const b=s.host.getBoundingClientRect();
    for(const control of [timed,reduce]){
      const slot=host.querySelector<HTMLElement>('[data-for='+control.element.id+']')!.getBoundingClientRect();
      control.draw(new Ui(ui.ctx,rect(slot.x-b.x,slot.y-b.y,size.x,size.y),control.element.id));
    }
  });
  const bar = document.querySelector<HTMLElement>('#commands')!;
  const layer=toolbarLayer(bar.closest('fieldset')!);
  for (const el of bar.querySelectorAll('button')){
    const icon=el.dataset.icon as 'Check'|'Info'|'Warning'|undefined;
    layer.attachButton(el,new Button(el.textContent!,{icon}));
  }
  await layer.ready;
  return {timed,reduce,wake:s.wake};
}

function toolbarLayer(container:HTMLElement) {
  const art = document.createElement('canvas');
  const brush = art.getContext('2d')!;
  art.width=art.height=1;
  brush.fillStyle=getComputedStyle(document.body).backgroundColor;
  brush.fillRect(0,0,1,1);
  return createGlassLayer({container,backdrop:art,backend});
}

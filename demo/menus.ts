import { Select, Material, Button, Context, createRenderer, Popup, rect, runFrames, Theme, Ui, vec2, type Icon } from '../src/index.ts';
import { DomMenu, DomSelect } from '../src/dom.ts';

type Row = {label:string; icon?:Icon; divider?:boolean};
const materials = { Default: null, Regular: Material.REGULAR, Clear: Material.CLEAR, Thick: Material.THICK };
const choices = (Object.keys(materials) as (keyof typeof materials)[]).map(label=>({label, material:materials[label]}));
const actions:Row[] = [
  {label:'Play next',icon:'Play'}, {label:'Add to favorites',icon:'Heart'},
  {label:'Share song',icon:'Share',divider:true}, {label:'View album',icon:'Music'}
];
const host = document.querySelector<HTMLElement>('#panel')!;
const output = document.querySelector('output')!;
const art = document.createElement('canvas');
const g=art.getContext('2d')!;
const photo = new Image();
const backend = new URLSearchParams(location.search).get('backend')==='webgl2'?'webgl2':'auto';
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const names=choices.map(c=>c.label);
const picker=new DomSelect(host,'Material',names,wake);
const menu=new DomMenu(host,new Button('Actions',{icon:'Layers',minWidth:120}),
  actions.map(item=>({...item,onSelect:()=>{output.textContent=item.label;}})),wake);
picker.onchange=value=>{output.textContent='Material · '+value;};
const reference=new Select(names);
const referenceButton=new Button('Actions',{icon:'Layers',minWidth:120});
const popup=new Popup();
const defaults=new Theme();
let ready=false;
const panes=await Promise.all(Array.from(document.querySelectorAll('canvas')).map(async (canvas,index)=>{
  const renderer=await createRenderer(canvas,backend);
  const theme=new Theme();
  const ctx=new Context(theme);
  ctx.glyphs=renderer.text;
  const native=index===1;
  if(!native){
    let last=vec2(-1,-1);
    ctx.accessHost={update(nodes){
      const hovered=menu.open?nodes.find(n=>n.role==='menuitem' && n.label===actions[menu.highlighted]?.label):null;
      const pos=hovered?.rect.center() ?? vec2(-1,-1);
      if(!pos.equals(last))ctx.pointerMove(last=pos);
    }};
  }
  const loop=runFrames(ctx,renderer,now=>{
    if(!ready)return;
    theme.reduceMotion=motion.matches;
    const {width,height}=canvas.getBoundingClientRect();
    const material=choices[picker.selected]!.material;
    theme.regular=material ?? defaults.regular;
    theme.thick=material ?? defaults.thick;
    ctx.begin(vec2(width,height),devicePixelRatio,now/1000);
    const gap=width*(width < 400 ? .05 : .1);
    const selectUi=new Ui(ctx,rect(gap,height*.2,Math.min(width*.44,190),height*.8),'material');
    const menuUi=new Ui(ctx,rect(width-gap-120,height*.2,120,height*.8),'actions');
    menu.popup.width=popup.width=Math.min(224,width-24);
    if(native){
      picker.draw(selectUi);
      menu.draw(menuUi);
    }else{
      reference.selected=picker.selected;
      reference.open=picker.open;
      reference.highlighted=picker.highlighted;
      selectUi.select(reference);
      popup.open=menu.open;
      menuUi.menuButton(referenceButton,popup,ui=>{
        for(const {label,icon,divider} of actions){
          if(divider)ui.separator();
          ui.menuItem(label,{icon});
        }
      });
    }
    ctx.end();
    renderer.render(art,ctx.paint,{ppp:devicePixelRatio});
  });
  return {canvas,loop,renderer};
}));
function wake(){if(ready)for(const pane of panes)pane.loop.wake();}
let mode='Photo';
function draw(){
  const b=host.getBoundingClientRect();
  const w=art.width=Math.round(b.width*devicePixelRatio),h=art.height=Math.round(b.height*devicePixelRatio);
  for(const {canvas} of panes){canvas.width=w;canvas.height=h;}
  const gradient=g.createLinearGradient(0,0,w,h);
  ['#59cdf5','#ad87ed','#ffba82'].forEach((c,i)=>gradient.addColorStop(i/2,c));
  g.fillStyle=gradient;g.fillRect(0,0,w,h);
  if(mode==='Photo'&&photo.naturalWidth){
    const k=Math.max(w/photo.width,h/photo.height);
    g.drawImage(photo,(w-photo.width*k)/2,(h-photo.height*k)/2,photo.width*k,photo.height*k);
  }else if(mode==='Stripes'){
    g.transform(1,0,-.6,1,0,0);g.fillStyle='#ffffffa0';
    for(let x=0;x<w+h;x+=36)g.fillRect(x,0,15,h);
  }
  wake();
}
for(const el of Array.from(document.querySelectorAll('nav button')))el.addEventListener('click',()=>{
  mode=el.textContent!;
  for(const other of Array.from(document.querySelectorAll('nav button')))other.setAttribute('aria-pressed',String(el===other));
  draw();
});
motion.addEventListener('change',wake);
photo.onload=draw;
photo.src='photo.jpg';
ready=true;
new ResizeObserver(draw).observe(host);
draw();
document.querySelector('small')!.textContent='device' in panes[0]!.renderer?'WebGPU':'WebGL2';

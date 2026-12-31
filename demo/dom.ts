import { Button } from '../src/index.ts';
import { rendererPicker, enableGlass } from './controls.ts';
import { createGlassLayer, type GlassMode } from '../src/dom.ts';

const container = document.querySelector('section')!;
const art = document.querySelector<HTMLCanvasElement>('#art')!;
const brush = art.getContext('2d')!;
let backend: GlassMode | 'auto' = 'auto';
let enabled = true;
const play = document.querySelector<HTMLButtonElement>('#play')!;
const output = document.querySelector('output')!;
const titles = ['Afterglow', 'High tide', 'Daybreak'];
let layer: ReturnType<typeof createGlassLayer> | undefined;
let index = 0;
let time = 0;
let animation = 0;

function draw() {
  const w = Math.round(container.clientWidth * devicePixelRatio);
  const h = Math.round(container.clientHeight * devicePixelRatio);
  if (art.width !== w) art.width = w;
  if (art.height !== h) art.height = h;
  const gradient = brush.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, ['#311079', '#003561', '#af1548'][index]!);
  gradient.addColorStop(.55, ['#f17499', '#78e8d7', '#ffb045'][index]!);
  gradient.addColorStop(1, '#4849c3');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, w, h);
  for (let i = 0; i < 10; i++) {
    brush.beginPath();
    brush.arc(w * (.5 + .42 * Math.sin(i * 2 + time)), h * (.5 + .45 * Math.cos(i * 3 + time)), h * (.06 + i * .016), 0, 2 * Math.PI);
    brush.fillStyle = ['#8e55f8', '#ffe48d', '#1454e5', '#ff505e', '#74eddf'][(i + index) % 5]!;
    brush.fill();
  }
  layer?.invalidate();
}

function change(step: number) {
  index = (index + step + titles.length) % titles.length;
  document.querySelector('#title')!.textContent = titles[index]!;
  document.querySelector('article p')!.textContent = 'Motion study 0' + (index + 1);
  draw();
}
function tick() {
  time += .008;
  draw();
  animation = requestAnimationFrame(tick);
}
play.onclick = () => {
  if (animation) {
    cancelAnimationFrame(animation);
    animation = 0;
  } else tick();
  play.setAttribute('aria-label', animation ? 'Pause motion' : 'Play motion');
  play.querySelector('path')!.setAttribute('d', animation ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3v18l15-9z');
};
document.querySelector<HTMLButtonElement>('#previous')!.onclick = () => change(-1);
document.querySelector<HTMLButtonElement>('#next')!.onclick = () => change(1);

async function setup() {
  layer?.destroy();
  layer = undefined;
  output.textContent = 'Original HTML';
  if (!enabled) return;

  const next = layer = createGlassLayer({ container, backdrop: art, backend });
  next.attach(document.querySelector('article')!, { material: 'regular' });
  for (const button of container.querySelectorAll('button')) {
    next.attachButton(button, new Button('', {size:button === play ? 'large' : 'regular'}));
  }
  await next.ready;
  if (layer === next) output.textContent = next.mode + ' · 4 HTML elements';
}
await Promise.all([
  rendererPicker(value=>{ backend=value as GlassMode | 'auto'; void setup(); }),
  enableGlass(value=>{ enabled=value; void setup(); }),
]);
new ResizeObserver(draw).observe(container);
draw();
document.querySelector('main')!.inert = false;
await setup();

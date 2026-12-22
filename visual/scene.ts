import { Context, Corner, Glass, Material, createRenderer, Switch, Theme, Ui, listen, rect, vec2 } from '../src/index.ts';

const canvas = document.querySelector('canvas')!;
const { width, height } = canvas;
const backdrop = document.createElement('canvas');
backdrop.width = width;
backdrop.height = height;
const brush = backdrop.getContext('2d')!;
const stripes = ['#19345c', '#37b8aa', '#ffe4a8', '#db644e'];
for (let x = 0; x < width; x += 24) {
  brush.fillStyle = stripes[(x / 24) % stripes.length]!;
  brush.fillRect(x, 0, 24, height);
}

const backend = new URLSearchParams(location.search).get('backend');
const renderer = await createRenderer(canvas, backend === 'webgl2' ? 'webgl2' : 'webgpu');
if ('device' in renderer) {
  const { device } = renderer;
  if (device.adapterInfo.architecture !== 'swiftshader') {
    throw new Error(`Expected SwiftShader, got ${device.adapterInfo.architecture}`);
  }
  device.addEventListener('uncapturederror', event => console.error(event.error.message));
  void device.lost.then(info => console.error(`WebGPU device lost: ${info.message}`));
}
const ctx = new Context(new Theme());
ctx.glyphs = renderer.text;
const toggle = new Switch(false, { scale: 2 });

export type Scene = 'materials' | 'switch' | 'indicators';
let frame = 0;

export async function draw(scene: Scene, targetFrame: number) {
  if (!Number.isInteger(targetFrame) || targetFrame < frame) {
    throw new Error(`Expected an integer frame >= ${frame}, got ${targetFrame}`);
  }
  if (scene === 'indicators' && frame === 0) {
    listen(canvas, ctx);
    brush.fillStyle = '#eeeeee';
    brush.fillRect(0, 0, width, height);
  }
  // Advance the springs at 60 Hz even when the software GPU takes longer to present.
  for (; frame <= targetFrame; frame++) {
    ctx.begin(vec2(width, height), 1, frame / 60);
    if (scene === 'materials') {
      [Material.THICK, Material.REGULAR, Material.CLEAR].forEach((material, i) => {
        ctx.paint.addGlass(Glass.of(rect(12 + i * 128, 20, 104, 104), Corner.radius(24), material));
      });
    } else if (scene === 'indicators') {
      new Ui(ctx, rect(24, 40, 64, 64), 'empty').name('Empty').gauge(0, '');
      // System font rasterization varies between the local and hosted Windows images.
      new Ui(ctx, rect(116, 40, 64, 64), 'battery').name('Battery').gauge(0.65, '');
      new Ui(ctx, rect(208, 40, 64, 64), 'full').name('Full').gauge(1, '');
      new Ui(ctx, rect(320, 60, 24, 24), 'activity').name('Loading files').spinner();
    } else {
      if (frame === 1) toggle.toggle();
      new Ui(ctx, rect(132, 45, 120, 54)).switch(toggle);
    }
    ctx.end();
    if (frame === targetFrame) renderer.render(backdrop, ctx.paint, { ppp: 1 });
  }
  if ('device' in renderer) await renderer.device.queue.onSubmittedWorkDone();
  else if (canvas.getContext('webgl2')!.getError()) throw new Error('WebGL rendering failed');
  return toggle.on;
}

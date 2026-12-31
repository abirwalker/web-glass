import { expect, test } from '@playwright/test';

test('MorphSelect keeps distant options reachable by scrollbar, wheel and keyboard', async ({page},info)=>{
  await page.goto('/visual/scene.html');
  await page.evaluate(async backend=>{
    const core='/dist/src/index.js', dom='/dist/src/dom.js';
    const {Context,Ui,vec2,rect,createRenderer}=await import(core) as typeof import('../src/index.ts');
    const {DomMorphSelect}=await import(dom) as typeof import('../src/dom.ts');
    const canvas=document.querySelector('canvas')!;
    canvas.width=240;
    canvas.height=160;
    const host=document.body;
    host.style.cssText='position:relative;width:240px;height:160px;overflow:hidden';
    const renderer=await createRenderer(canvas,backend==='webgpu'?'webgpu':'webgl2');
    const ctx=new Context();
    ctx.glyphs=renderer.text;
    ctx.theme.reduceMotion=true;
    const picker=new DomMorphSelect(host,'Letters',Array.from('ABCDEFGH'),()=>requestAnimationFrame(draw));
    function draw(){
      ctx.begin(vec2(240,160),1,performance.now()/1000);
      picker.draw(new Ui(ctx,rect(10,60,130,44)));
      ctx.end();
    }
    draw();
  },info.project.name);
  const trigger=page.getByRole('button',{name:/Letters/});
  await trigger.click();
  const last=page.getByRole('menuitemradio',{name:'H',exact:true});
  const first=page.getByRole('menuitemradio',{name:'A',exact:true});
  await expect(first).toBeInViewport();
  await expect(last).not.toBeInViewport();
  expect(await last.evaluate(el => el.style.width)).toBe('initial');
  const row=(await first.boundingBox())!;
  const x=row.x+row.width-2, y=row.y+18;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x-30,y+95,{steps:5});
  await page.mouse.up();
  await expect(last).toBeInViewport();
  await expect(page.locator('button[aria-label^="Letters:"]')).toHaveAttribute('aria-expanded','true');
  await page.mouse.click(x,y);
  await expect(first).toBeInViewport();
  await page.getByRole('menuitemradio',{name:'B',exact:true}).hover();
  await page.mouse.wheel(0,500);
  await expect(last).toBeInViewport();
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitemradio',{name:'A',exact:true})).toBeInViewport();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAccessibleName(/H/);
});

import { expect, test } from '@playwright/test';

test.use({viewport:{width:900,height:750}, reducedMotion:'reduce'});

test('Backdrop picker and toast controls support keyboard and pointer input', async ({page},info)=>{
  await page.goto('/demo/toast-parity.html?backend='+info.project.name);
  const timer = page.getByRole('switch',{name:/Auto-dismiss/});
  await timer.click();
  await expect(timer).toBeChecked();
  await timer.press('Space');
  await expect(timer).not.toBeChecked();
  await page.setViewportSize({width:360,height:740});
  await page.getByRole('button',{name:'Warning'}).click();
  await expect(page.getByRole('status').first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.goto('/demo/compare.html?backend='+info.project.name);
  const photo = page.getByRole('radio',{name:'Photo'});
  await photo.click();
  await expect(photo).toBeChecked();
  await photo.press('ArrowRight');
  await expect(page.getByRole('radio',{name:'Stripes'})).toBeChecked();
});

test('DOM demo renderer and glass controls', async ({page},info)=>{
  await page.goto('/demo/dom.html?backend='+info.project.name);
  const enabled = page.getByRole('checkbox',{name:'Apply glass'});
  await enabled.press('Space');
  await expect(page.locator('output')).toHaveText('Original HTML');
  await enabled.click();
  await page.getByRole('button',{name:/Renderer/}).click();
  await page.getByRole('menuitemradio',{name:'SVG'}).click();
  await expect(page.locator('output')).toContainText('svg');
});

test('DOM hit targets leave canvas switches, checkboxes and segments pixel-identical', async ({page},info)=>{
  await page.goto('/visual/scene.html');
  await page.evaluate(async backend=>{
    const core='/dist/src/index.js', dom='/dist/src/dom.js';
    const {Context,Ui,vec2,rect,createRenderer,Switch,Checkbox,Segmented}=await import(core) as typeof import('../src/index.ts');
    const {DomSwitch,DomCheckbox,DomSegmented}=await import(dom) as typeof import('../src/dom.ts');
    const art=document.querySelector('canvas')!;
    art.remove();
    art.width=320;
    art.height=180;
    const g=art.getContext('2d')!;
    for (let x=0;x<320;x+=20) {
      g.fillStyle=x%40?'#ffba48':'#324053';
      g.fillRect(x,0,20,180);
    }
    for (const native of [false,true]) {
      const host=document.createElement('div');
      host.style.position='relative';
      document.body.append(host);
      const canvas=document.createElement('canvas');
      host.append(canvas);
      canvas.width=320;
      canvas.height=180;
      const renderer=await createRenderer(canvas,backend==='webgpu'?'webgpu':'webgl2');
      const ctx=new Context();
      ctx.glyphs=renderer.text;
      const wake=()=>ctx.requestRepaint();
      const measure=(label:string,size:number)=>renderer.text.layout(label,{size,weight:600}).width;
      const names=['One','Two','Three'];
      const toggle=native?new DomSwitch(host,'Motion',wake,true,{scale:1.2}):new Switch(true,{scale:1.2});
      const check=native?new DomCheckbox(host,'Apply',wake,true):new Checkbox('Apply',true);
      const picker=native?new DomSegmented(host,'Style',names,measure,wake,1):new Segmented(names,1,measure);
      for(let i=1;i<=3;++i) {
        ctx.begin(vec2(320,180),1,i/60);
        const ui=new Ui(ctx,rect(12,12,296,156));
        if(toggle instanceof DomSwitch) toggle.draw(ui); else ui.switch(toggle);
        if(check instanceof DomCheckbox) check.draw(ui); else ui.checkbox(check);
        if(picker instanceof DomSegmented) picker.draw(ui); else ui.segmented(picker);
        ctx.end();
        renderer.render(art,ctx.paint,{ppp:1});
      }
    }
  },info.project.name);
  const panes=page.locator('canvas');
  const first=await panes.first().screenshot();
  expect((await panes.last().screenshot()).equals(first)).toBe(true);
});

test('pressed toolbar controls render a curved rim beyond the resting edge', async ({page},info)=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/demo/toast-parity.html?backend='+info.project.name);
  for (const [id, direction] of [['dismiss',1],['timed',-1]] as const) {
    const control=page.locator('#'+id);
    await expect(control).toBeEnabled();
    await control.hover();
    const box=(await control.boundingBox())!;
    const x=box.x+box.width/2, y=box.y+box.height/2;
    await page.mouse.down();
    await page.mouse.move(x+direction*75,y,{steps:5});
    const edge = id==='timed' ? (await page.locator('[data-for=timed]').boundingBox())!.x : box.x+box.width;
    const clip = {x:Math.round(edge)+(direction>0?0:-25),y:Math.round(y)-20,width:25,height:40};
    await expect.poll(async()=>{
      const png=(await page.screenshot({clip})).toString('base64');
      return page.evaluate(async ({png,direction})=>{
        const image=new Image();
        image.src='data:image/png;base64,'+png;
        await image.decode();
        const g=document.createElement('canvas').getContext('2d')!;
        g.drawImage(image,0,0);
        const pixels=g.getImageData(0,0,25,40).data;
        // Read outward from the resting edge. The outermost pixel samples the backdrop.
        const rowWidths=Array.from({length:40},(_,y)=>{
          const background=pixels[4*(y*25+(direction>0?24:0))]!;
          for(let x=24;x>=0;x--){
            const offset=4*(y*25+(direction>0?x:24-x));
            if(pixels[offset]! > background+15) return x+1;
          }
          return 0;
        });
        const reach=Math.max(...rowWidths);
        return reach>=5 && rowWidths.filter(w=>w>=4).length>=8 &&
          rowWidths.some(w=>w>0 && w<reach-1);
      },{png,direction});
    }).toBe(true);
    const canvas=page.locator(id==='dismiss'?'fieldset > canvas':'#toggles canvas');
    const surface=(await canvas.boundingBox())!;
    expect(surface.x).toBeLessThan(box.x-12);
    expect(surface.x+surface.width).toBeGreaterThan(box.x+box.width+12);
    await page.mouse.up();
  }
});

declare global {
  interface Window {
    drawTargets: (mode: 'full'|'partial'|'hidden'|'inert')=>void;
  }
}

test('DOM targets respect clipping, switch padding, label changes and inert parents', async ({page})=>{
  await page.goto('/visual/scene.html');
  await page.evaluate(async ()=>{
    const core='/dist/src/index.js', dom='/dist/src/dom.js';
    const {Context,Ui,vec2,rect}=await import(core) as typeof import('../src/index.ts');
    const {DomSwitch,DomCheckbox,DomSegmented}=await import(dom) as typeof import('../src/dom.ts');
    const host=document.body;
    host.style.position='relative';
    const ctx=new Context();
    ctx.theme.reduceMotion=true;
    let mode: Parameters<typeof window.drawTargets>[0]='full';
    const wake=()=>requestAnimationFrame(()=>window.drawTargets(mode));
    const toggle=new DomSwitch(host,'Motion',wake);
    const box=new DomCheckbox(host,'Before',wake);
    const segments=new DomSegmented(host,'Mode',['Left','Right'],()=>40,wake);
    window.drawTargets=next=>{
      mode=next;
      ctx.begin(vec2(320,180),1,performance.now()/1000);
      const draw=()=>{
        const ui=new Ui(ctx,rect(30,20,160,160));
        if(mode==='partial') ui.clip=rect(40,0,70,180);
        if(mode==='hidden') ui.clip=rect(220,0,20,180);
        toggle.draw(ui);
        if(mode==='partial') box.label='After';
        box.draw(ui);
        segments.draw(ui);
      };
      if(mode==='inert') ctx.withInert(draw); else draw();
      ctx.end();
    };
    window.drawTargets('full');
  });
  const toggle=page.locator('[role=switch]');
  const box=page.locator('[role=checkbox]');
  const radios=page.locator('[role=radio]');
  await page.mouse.click(27,25);
  await expect(toggle).toBeChecked();
  await page.evaluate(()=>window.drawTargets('partial'));
  await expect(box).toHaveAccessibleName('After');
  for(const el of [toggle,box,radios.first()]){
    const bounds=(await el.boundingBox())!;
    expect(bounds.x).toBe(40);
    await page.mouse.click(35,bounds.y+5);
  }
  await expect(toggle).toBeChecked();
  await expect(box).not.toBeChecked();
  await radios.first().press('ArrowRight');
  await expect(radios.first()).toBeChecked();
  await page.mouse.click(45,25);
  await expect(toggle).not.toBeChecked();
  await page.mouse.move(50,25);
  await page.mouse.down();
  for(const mode of ['inert','hidden'] as const){
    await page.evaluate(value=>window.drawTargets(value),mode);
    for(const el of [toggle,box,radios.first(),radios.last()]) {
      await expect(el).toBeDisabled();
      await expect(el).not.toBeFocused();
    }
    await page.mouse.up();
    await page.mouse.click(45,25);
    await page.evaluate(()=>window.drawTargets('full'));
    await expect(toggle).not.toBeChecked();
  }
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
});

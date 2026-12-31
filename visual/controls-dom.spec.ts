import { expect, test } from '@playwright/test';

test.use({viewport:{width:900,height:750}, reducedMotion:'reduce'});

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

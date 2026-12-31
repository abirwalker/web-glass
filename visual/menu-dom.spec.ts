import { expect, test } from '@playwright/test';

for (const material of ['Default','Clear','Thick','Regular']) {
test(`menus match the canvas widgets outside native labels · ${material}`, async ({page},info)=>{
  await page.setViewportSize({width:1200,height:820});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/demo/menus.html?backend='+info.project.name);
  await expect(page.locator('small')).toHaveText(info.project.name==='webgpu'?'WebGPU':'WebGL2');
  await page.getByRole('radio',{name:'Stripes'}).click();
  const select=page.getByRole('button',{name:/Material:/});
  const actions=page.getByRole('button',{name:'Actions'});
  const compare=async()=>{
    await page.mouse.move(0,0);
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const png=(await page.locator('article').screenshot()).toString('base64');
    return page.evaluate(async data=>{
      const img=new Image();
      img.src='data:image/png;base64,'+data;
      await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=img.width;
      canvas.height=img.height;
      const g=canvas.getContext('2d')!;
      g.drawImage(img,0,0);
      const article=document.querySelector('article')!.getBoundingClientRect();
      const panel=document.querySelector('#panel')!;
      const right=panel.getBoundingClientRect();
      const left=document.querySelector('#canvas')!.getBoundingClientRect();
      const y=Math.round(left.y-article.y);
      const pixels=(x:number)=>g.getImageData(Math.round(x-article.x),y,left.width,left.height).data;
      const a=pixels(left.x),b=pixels(right.x);
      const labels=Array.from(panel.querySelectorAll('button:not([aria-expanded=true])')).map(el=>{
        const range=document.createRange();
        range.selectNodeContents(el.firstChild!);
        return range.getBoundingClientRect();
      }).filter(r=>r.width);
      let diff=0;
      const w=left.width;
      for(let i=0;i<a.length;i+=4){
        if(Math.abs(a[i]!-b[i]!)<=3&&Math.abs(a[i+1]!-b[i+1]!)<=3&&Math.abs(a[i+2]!-b[i+2]!)<=3)continue;
        const p=i>>2,x=right.x+p%w,py=right.y+Math.floor(p/w);
        if(!labels.some(r=>x>=r.left-3&&x<=r.right+3&&py>=r.top-3&&py<=r.bottom+3))diff++;
      }
      return diff;
    },png);
  };
    await select.click();
    await page.getByRole('menuitemradio',{name:material}).click();
    await expect(select).toHaveText(material);
    await expect.poll(compare,{message:'Triggers · '+material,timeout:15000}).toBeLessThanOrEqual(12);
    await select.click();
    await expect.poll(compare,{message:'Select · '+material,timeout:15000}).toBeLessThanOrEqual(12);
    await page.keyboard.press('Escape');
    await actions.click();
    await expect.poll(compare,{message:'Actions · '+material,timeout:15000}).toBeLessThanOrEqual(12);
    await page.keyboard.press('Escape');
});
}

test('actions restore focus and repeated labels retain the selected index', async ({page},info)=>{
  await page.setViewportSize({width:1200,height:820});
  await page.goto('/demo/menus.html?backend='+info.project.name);
  await page.waitForSelector('small:not(:empty)');
  const trigger=page.getByRole('button',{name:'Actions'});
  await trigger.press('ArrowUp');
  await expect(page.getByRole('menuitem',{name:'View album'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText('View album');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(2,2);
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  const result=await page.evaluate(async()=>{
    const path='/dist/src/dom.js';
    const {DomSelect}=await import(path) as typeof import('../src/dom.ts');
    const picker=new DomSelect(document.body,'Album',['Live','Live'],()=>{});
    picker.root.hidden=false;
    picker.trigger.click();
    picker.rows[1]!.click();
    const checked=picker.rows.map(row=>row.getAttribute('aria-checked'));
    picker.dispose();
    return {checked,attached:picker.root.isConnected};
  });
  expect(result).toEqual({checked:['false','true'],attached:false});
});

test('native controls keep one accessibility tree and honor button overrides', async ({page})=>{
  await page.goto('/visual/scene.html');
  const result=await page.evaluate(async()=>{
    const core='/dist/src/index.js',dom='/dist/src/dom.js';
    const {Button,Context,Corner,Theme,Ui,vec2,Color}=await import(core) as typeof import('../src/index.ts');
    const {DomSelect,DomMenu,createGlassLayer}=await import(dom) as typeof import('../src/dom.ts');
    const host=document.createElement('div');
    host.style.cssText='position:relative;width:320px;height:200px';
    document.body.append(host);
    const ctx=new Context();
    let count=0;
    ctx.accessHost={update(nodes){count+=nodes.length;}};
    const select=new DomSelect(host,'Material',['Regular','Clear'],()=>{});
    const menu=new DomMenu(host,new Button('Actions'),[{label:'Play',onSelect(){}}],()=>{});
    ctx.begin(vec2(320,200),1,0);
    const ui=new Ui(ctx,ctx.screen);
    select.draw(ui);
    menu.draw(ui);
    ctx.end();
    select.dispose();
    menu.dispose();
    const theme=new Theme();
    theme.accent=Color.RED;
    const layer=createGlassLayer({container:host,backend:'css',theme});
    const el=document.createElement('button');
    host.append(el);
    const button=new Button('Apply',{corner:Corner.circular(6)});
    layer.attachButton(el,button);
    await layer.ready;
    const before=getComputedStyle(el).backgroundColor;
    button.selected=true;
    layer.invalidate();
    await new Promise(requestAnimationFrame);
    const after=getComputedStyle(el);
    const values={count,before,color:after.backgroundColor,radius:after.borderRadius};
    layer.destroy();
    return values;
  });
  expect(result.count).toBe(0);
  expect(result.radius).toBe('6px');
  expect(result.color).not.toBe(result.before);
  expect(result.color).toContain('255, 59, 48');
});

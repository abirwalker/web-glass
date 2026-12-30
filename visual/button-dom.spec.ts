import { expect, test } from '@playwright/test';

test('native activation stays on the DOM side when input crosses panes', async ({page}, info) => {
  await page.setViewportSize({width:1200,height:820});
  await page.goto('/demo/compare.html?backend=' + info.project.name);
  const status = page.locator('output');
  await expect(page.locator('small')).toContainText('DOM · ' + info.project.name);
  const photo = page.getByRole('button',{name:'Photos'});
  const play = page.getByRole('button',{name:'Play',exact:true});
  const box = (await photo.boundingBox())!;
  const left = (await page.locator('#canvas').boundingBox())!;
  const right = (await page.locator('#panel').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const target = x - right.x + left.x;
  await page.mouse.click(target,y);
  await expect(status).toHaveText('Canvas · Photos');
  await photo.press('Space');
  await page.waitForTimeout(120);
  await expect(status).toHaveText('DOM · Photos');
  await play.focus();
  await page.keyboard.down('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.up('Space');
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(target,y,{steps:6});
  await page.mouse.up();
  await page.waitForTimeout(150);
  await expect(status).toHaveText('DOM · Photos');
  await play.press('Enter');
  await expect(status).toHaveText('DOM · Play');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.mouse.move(x,y);
  await page.mouse.down();
  await expect.poll(()=>photo.locator('span').evaluate(s=>getComputedStyle(s).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)');
  await page.mouse.up();
});

test('native button adapts to its backdrop and restores existing content', async ({page}, info) => {
  await page.goto('/visual/scene.html');
  await page.evaluate(async backend => {
    const path = '/dist/src/dom.js';
    const {createGlassLayer} = await import(path) as typeof import('../src/dom.ts');
    const art = document.createElement('canvas');
    const ctx = art.getContext('2d')!;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:100';
    const button = document.createElement('button');
    const label = document.createElement('strong');
    label.textContent = 'Save';
    button.append(label);
    host.append(button);
    document.body.append(host);
    const layer = createGlassLayer({container:host,backdrop:art,backend:backend==='webgl2'?'webgl2':'webgpu'});
    const off = layer.attachButton(button);
    ctx.fillRect(0,0,300,150);
    await layer.ready;
    Object.assign(window,{light:()=>{
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,300,150);
      layer.invalidate();
    },finish:()=>{
      off();
      layer.destroy();
      return button.firstChild === label && !button.hasAttribute('data-web-glass') && !host.querySelector('canvas');
    }});
  },info.project.name);
  const label = page.locator('button strong');
  await expect(label).toHaveCSS('color','rgb(252, 252, 252)');
  await page.evaluate('window.light()');
  await expect(label).toHaveCSS('color','rgb(10, 10, 10)');
  expect(await page.evaluate('window.finish()')).toBe(true);
});
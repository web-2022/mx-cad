import {test} from 'node:test';
import assert from 'node:assert/strict';
import {_electron as electron,chromium,expect} from '@playwright/test';
import {makeDm} from '../scripts/block-fixture.mjs';

test('menú por puntero, tamaño de estadísticas y opciones de General',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  await page.setViewportSize({width:1450,height:900});
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4180/');
  await page.setInputFiles('#file-input',{name:'demo.dm',mimeType:'application/octet-stream',buffer:makeDm()});
  await page.waitForSelector('.block-legend');
  const menu=page.locator('#block-menu summary'),stats=page.locator('[data-block-tool="stats"]');
  await menu.hover();await expect(stats).toBeVisible();
  await page.mouse.move(1,1);await expect(stats).toBeHidden();
  await menu.hover();await stats.click();
  const dialog=page.locator('.block-statistics');
  await expect(dialog.locator('tbody tr')).toHaveCount(9);
  for(const [edge,dx,dy] of [['e',45,0],['s',0,22],['se',25,20],['nw',20,15]]){
   const before=await dialog.boundingBox(),grip=await dialog.locator('[data-edge="'+edge+'"]').boundingBox();
   const x=grip.x+grip.width/2,y=grip.y+grip.height/2;
   await page.mouse.move(x,y);await page.mouse.down();
   await page.mouse.move(x+dx,y+dy,{steps:5});await page.mouse.up();
   const after=await dialog.boundingBox(),sign=edge==='nw'?-1:1;
   assert.equal(Math.sign(after.width-before.width),dx?sign:0);
   assert.equal(Math.sign(after.height-before.height),dy?sign:0);
  }
  await dialog.locator('button').click();
  const general=page.locator('.general summary');
  for(const visible of [false,true]){
   await general.click();await page.click('.general #panel-toggle');
   await expect(page.locator('.sidebar')).toBeVisible({visible});
  }
  await general.click();await expect(page.locator('.general #export')).toBeEnabled();
  if(browser){
   const download=page.waitForEvent('download');
   await page.click('.general #export');
   assert.match((await download).suggestedFilename(),/\.png$/i);
  }
 }finally{await browser?.close();await app?.close();}
});

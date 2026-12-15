import {test} from 'node:test';
import assert from 'node:assert/strict';
import {_electron as electron,chromium,expect} from '@playwright/test';
import {createTemporaryProject} from './project-actions.mjs';
import {makeDm} from '../scripts/block-fixture.mjs';

test('recuperación local conserva archivos y dibujos, y Nuevo proyecto elimina la copia',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  await page.setViewportSize({width:1450,height:900});
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4180/');
  const status=page.locator('#local-session');
  const record=()=>page.evaluate(async()=>{
   const db=await new Promise(resolve=>{const request=indexedDB.open('mx-cad-session-v1');request.onsuccess=()=>resolve(request.result);});
   const read=db.transaction('session').objectStore('session').get('current');
   const data=await new Promise(resolve=>read.onsuccess=()=>resolve(read.result));
   db.close();return data?JSON.parse(data.json):null;
  });
  await page.setInputFiles('#file-input',{name:'demo.dm',mimeType:'application/octet-stream',buffer:makeDm()});
  await expect(page.locator('.block-legend')).toBeVisible();
  await expect(status).toHaveText('Sesión guardada localmente',{timeout:15000});
  const original=await record();
  await page.click('#draw-new-file');
  await page.click('[aria-label="Cerrar leyenda gráfica"]');
  await expect.poll(async()=>(await record()).state.entries[0].state.block.legendClosed).toBe(true);
  assert.deepEqual((await record()).keys,original.keys);
  await page.reload();
  await expect(status).toHaveText(/Sesión (restaurada|guardada)/,{timeout:15000});
  await expect(page.locator('#stat-files')).toHaveText('2');
  await expect(page.locator('.block-legend')).toBeHidden();
  await expect(page.locator('#project-tree')).toContainText('demo.dm');
  await createTemporaryProject(page);
  await expect.poll(record).toBe(null);
  await page.reload();
  await expect(status).toHaveText('Guardado local activo');
  await expect(page.locator('#stat-files')).toHaveText('0');
 }finally{await browser?.close();await app?.close();}
});

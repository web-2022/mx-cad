import {createTemporaryProject,projectAction,downloadProject} from './project-actions.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {_electron as electron,chromium,expect} from '@playwright/test';import {msrFixture} from './msr-fixture.mjs';
async function download(page,app,browser,button,name){
 await fs.mkdir('test-results',{recursive:true});const target=path.resolve('test-results/'+name);
 const action=()=>button==='#save-project-top'?downloadProject(page,()=>projectAction(page,button),name):page.locator(button).click();
 if(browser){const event=page.waitForEvent('download');await action();await(await event).saveAs(target);}
 else{await app.evaluate(({session},target)=>{global.__msrSaved=false;session.defaultSession.once('will-download',(_e,item)=>{item.setSavePath(target);item.once('done',(_e,state)=>global.__msrSaved=state==='completed');});},target);await action();await expect.poll(()=>app.evaluate(()=>global.__msrSaved)).toBe(true);}
 return target;
}
test('native MSR picking, backup pairing, explicit DXF export, native project round trip and drag/drop',{timeout:180000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage({viewport:{width:1500,height:1000}}):await app.firstWindow();if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const bytes=msrFixture({freeTail:true});await page.locator('#file-input').setInputFiles([{name:'surface.msr',mimeType:'application/octet-stream',buffer:bytes},{name:'surface.msr%',mimeType:'application/octet-stream',buffer:bytes}]);
  await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.cad3D()?.metrics.triangles)).toBe(2);await page.locator('#busy').waitFor({state:'hidden'});
  await expect(page.locator('#project-tree .file-branch')).toHaveCount(1);await expect(page.locator('#project-properties')).toContainText('MSR nativo experimental');await expect(page.locator('#project-properties')).toContainText('4 vértices · 2 caras');await expect(page.locator('#project-properties')).toContainText('Unidades no declaradas');assert.equal(await page.evaluate(()=>window.mxCadBenchmark.cad3D().heightSummary.min),1500);
  await page.locator('#save-as').click();await expect(page.locator('#save-details')).toContainText('No es escritura MSR');const exported=await download(page,app,browser,'#save-confirm','native-surface.dxf');const dxf=await fs.readFile(exported,'utf8');assert.match(dxf,/MSR_SUPERFICIES/);assert.match(dxf,/9000010/);assert.match(dxf,/\$INSUNITS\n70\n0/);
  const saved=await download(page,app,browser,'#save-project-top','native-msr.mxproject'),manifest=JSON.parse(await fs.readFile(saved,'utf8'));assert.equal(manifest.entries.length,1);assert.equal(manifest.entries[0].companions.length,1);for(const name of ['surface.msr','surface.msr%']){const asset=manifest.assets.find(a=>a.name===name);assert.ok(asset);assert.deepEqual(Buffer.from(asset.data,'base64'),bytes);}
  await createTemporaryProject(page);await page.locator('#project-input').setInputFiles(saved);await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.cad3D()?.metrics.triangles)).toBe(2);
  await page.locator('#file-input').setInputFiles({name:'unsupported-lines.msr',mimeType:'application/octet-stream',buffer:msrFixture({polygon:true})});await page.locator('#busy').waitFor({state:'hidden'});await expect(page.locator('#notice')).toContainText('polígonos o polilíneas');await expect(page.locator('#project-tree .file-branch')).toHaveCount(1);assert.equal(await page.evaluate(()=>window.mxCadBenchmark.cad3D().metrics.triangles),2);
  await page.evaluate(data=>{const transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array(data)],'dropped.msr'));document.querySelector('#viewport').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));},[...msrFixture()]);await expect(page.locator('#project-tree .file-branch')).toHaveCount(2);await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.cad3D()?.metrics.triangles)).toBe(4);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();}
});

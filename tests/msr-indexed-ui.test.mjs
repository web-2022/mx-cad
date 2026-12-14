import{test}from'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import path from'node:path';import{chromium,_electron as electron,expect}from'@playwright/test';import{fragmentedMsr}from'./msr-fragments-fixture.mjs';import{createTemporaryProject,projectAction,downloadProject}from'./project-actions.mjs';
test('large native MSR uses complete indexed geometry and original color, persists appearance and source in projects',{timeout:180000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined,app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{const page=browser?await browser.newPage({viewport:{width:1600,height:1000}}):await app.firstWindow();await page.setViewportSize({width:1600,height:1000});page.setDefaultTimeout(20000);if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');const errors=[];page.on('pageerror',e=>errors.push(e.message));const bytes=fragmentedMsr({large:true});await page.locator('#file-input').setInputFiles({name:'fragmented.msr',mimeType:'application/octet-stream',buffer:bytes});await expect(page.locator('.bim-stage canvas')).toBeVisible({timeout:30000});await page.locator('#busy').waitFor({state:'hidden'});const report=await page.evaluate(()=>window.mxCadBenchmark.model().describe().msr);assert.equal(report.triangles,100352);assert.equal(report.vertices,50625);assert.deepEqual(report.colors,['#336699']);await expect(page.locator('#project-properties')).toContainText('100352 caras');await expect(page.locator('#save-as')).toBeDisabled();await page.locator('#msr-wire').check();await page.locator('#msr-color').fill('#11aa33');await page.locator('#msr-color').dispatchEvent('change');await page.locator('#msr-opacity').evaluate(e=>{e.value='0.5';e.dispatchEvent(new Event('input',{bubbles:true}));});const appearance=await page.evaluate(()=>window.mxCadBenchmark.model().getSession().appearance);assert.deepEqual(appearance,{wire:true,color:'#11aa33',opacity:.5});
 const target=path.resolve('test-results/native-indexed.mxproject');if(browser){const download=page.waitForEvent('download');await downloadProject(page,()=>projectAction(page,'#save-project-top'),'native-indexed');await(await download).saveAs(target);}else{await app.evaluate(({session},target)=>{global.__msrIndexedSaved=false;session.defaultSession.once('will-download',(_event,item)=>{item.setSavePath(target);item.once('done',(_event,state)=>global.__msrIndexedSaved=state==='completed');});},target);await downloadProject(page,()=>projectAction(page,'#save-project-top'),'native-indexed');await expect.poll(()=>app.evaluate(()=>global.__msrIndexedSaved)).toBe(true);}
 const project=JSON.parse(await fs.readFile(target,'utf8')),source=project.assets.find(a=>a.name==='fragmented.msr');assert.deepEqual(Buffer.from(source.data,'base64'),bytes);await createTemporaryProject(page);await page.locator('#project-input').setInputFiles(target);await expect(page.locator('.bim-stage canvas')).toBeVisible({timeout:30000});await page.locator('#busy').waitFor({state:'hidden'});assert.deepEqual(await page.evaluate(()=>window.mxCadBenchmark.model().getSession().appearance),appearance);await expect(page.locator('#msr-wire')).toBeChecked();await page.locator('#msr-original').click();assert.equal(await page.evaluate(()=>window.mxCadBenchmark.model().getSession().appearance.color),null);await page.locator('#msr-wire').uncheck();await page.locator('#nav-front').click();await page.locator('#nav-iso').click();await page.locator('#tool-select').click();const r=await page.locator('.bim-stage canvas').boundingBox();await page.mouse.click(r.x+r.width/2,r.y+r.height/2);await expect(page.locator('#bim-properties')).toContainText('Vértices');await expect(page.locator('#bim-properties')).toContainText('#336699');await page.keyboard.press('Escape');await createTemporaryProject(page);await page.locator('#file-input').setInputFiles({name:'small-colored.msr',mimeType:'application/octet-stream',buffer:fragmentedMsr()});await expect(page.locator('#viewer-3d canvas')).toBeVisible();await page.locator('#busy').waitFor({state:'hidden'});assert.match(await page.evaluate(()=>window.mxCadBenchmark.cad3D().originalColors[0]),/^(#336699|rgb\(51,\s*102,\s*153\))$/);assert.equal(await page.evaluate(()=>window.mxCadBenchmark.cad3D().getSession().opacity),1);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();}
});

test('joint MSR scene keeps independent file visibility and a shared origin',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']
 }):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');
  const files=[false,true].map(large=>({name:large?'large.msr':'small.msr',mimeType:'application/octet-stream',buffer:fragmentedMsr({large})}));
  await page.locator('#file-input').setInputFiles(files);
  await expect(page.locator('#mode-badge')).toContainText('ESCENA CONJUNTA',{timeout:45000});
  const visible=()=>page.evaluate(()=>{
   const model=window.mxCadBenchmark.model();
   return model.root.children.filter(m=>m.visible&&m.isMesh).reduce((n,m)=>n+m.geometry.index.count/3,0);
  });
  const small=page.getByLabel('Mostrar archivo small.msr',{exact:true});
  const large=page.getByLabel('Mostrar archivo large.msr',{exact:true});
  assert.equal(await visible(),100354);
  await small.uncheck();assert.equal(await visible(),100352);
  await small.check();await large.uncheck();assert.equal(await visible(),2);
  await large.check();assert.equal(await visible(),100354);
  const starts=await page.evaluate(()=>window.mxCadBenchmark.model().root.children.filter(m=>m.isMesh).map(m=>[...m.geometry.attributes.position.array.slice(0,3)]));
  assert.deepEqual(starts[0],starts[1]);
 }finally{await browser?.close();await app?.close();}
});

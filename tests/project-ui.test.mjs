import {createTemporaryProject,projectAction,downloadProject} from './project-actions.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import {_electron as electron,chromium,expect} from '@playwright/test';import fs from 'node:fs/promises';import path from 'node:path';import {makeDm} from '../scripts/block-fixture.mjs';
const dxf=x=>Buffer.from([0,'SECTION',2,'HEADER',9,'$INSUNITS',70,6,0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'LINE',5,'A',8,'0',62,1,10,x,20,8400000,30,5000,11,x+20,21,8400000,31,5000,0,'ENDSEC',0,'EOF'].join('\n')+'\n');
async function save(app,page,name,button){await fs.mkdir('test-results',{recursive:true});const target=path.resolve('test-results/'+name);await app.evaluate(({session},target)=>{global.__projectSaved=false;session.defaultSession.once('will-download',(_e,item)=>{item.setSavePath(target);item.once('done',(_e,state)=>{global.__projectSaved=state==='completed';});});},target);await downloadProject(page, () => button ? button.click() : projectAction(page, '#save-project-top'), name);await expect.poll(()=>app.evaluate(()=>global.__projectSaved)).toBe(true);return target;}
async function select(page,name){await page.locator('#project-tree').getByRole('button',{name:'▣ '+name,exact:true}).click();await page.locator('#project-properties').getByRole('button',{name:'Abrir individualmente',exact:true}).click();await page.locator('#busy').waitFor({state:'hidden'});await expect(page.locator('#tab')).toHaveText(name);}
test('multi-CAD project retains edits and traces, combines WCS, saves and reopens locally',{timeout:180000},async()=>{const app=await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});try{const page=await app.firstWindow();await page.setViewportSize({width:1500,height:1000});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.locator('#file-input').setInputFiles({name:'plan-a.dxf',mimeType:'application/dxf',buffer:dxf(340000)});await page.locator('#busy').waitFor({state:'hidden'});await page.getByLabel('Mostrar archivo plan-a.dxf',{exact:true}).uncheck();await expect(page.locator('#viewer')).toBeHidden();await expect(page.locator('#export')).toBeDisabled();await page.getByLabel('Mostrar archivo plan-a.dxf',{exact:true}).check();await expect(page.locator('#viewer')).toBeVisible();await page.locator('#tool-select').click();const box=await page.locator('#viewer canvas').boundingBox();await page.mouse.click(box.x+box.width/2,box.y+box.height/2);await expect(page.locator('#entity-color')).toBeVisible();await page.locator('#entity-color').fill('#123456');await page.locator('#entity-color').dispatchEvent('change');await page.keyboard.press('Escape');await page.locator('#tool-line').click();await page.mouse.click(box.x+box.width*.3,box.y+box.height*.4);await page.mouse.click(box.x+box.width*.6,box.y+box.height*.6);await page.keyboard.press('Escape');await page.locator('#file-input').setInputFiles({name:'plan-b.dxf',mimeType:'application/dxf',buffer:dxf(340040)});await page.locator('#busy').waitFor({state:'hidden'});await select(page,'plan-a.dxf');await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.document().entities[0].trueColor)).toBe(0x123456);await page.locator('#project-tree').getByRole('button',{name:'Volver a la escena del proyecto',exact:true}).click();await expect(page.locator('#viewer-3d')).toBeVisible();await expect(page.locator('#save-as')).toBeDisabled();await page.locator('#nav-top').click();await expect(page.locator('#tool-line')).not.toBeVisible();await page.locator('#project-tree').getByRole('button',{name:'▣ plan-a.dxf',exact:true}).click();const lineGeometry=await page.evaluate(()=>window.mxCadBenchmark.cad3D().lines.geometry.uuid);await page.getByLabel('Color visual de plan-a.dxf',{exact:true}).fill('#00ffff');await page.getByLabel('Color visual de plan-a.dxf',{exact:true}).dispatchEvent('change');await expect.poll(()=>page.evaluate(()=>Array.from(window.mxCadBenchmark.cad3D().lines.geometry.getAttribute('color').array.slice(0,3)))).toEqual([0,1,1]);assert.equal(await page.evaluate(()=>window.mxCadBenchmark.cad3D().lines.geometry.uuid),lineGeometry);assert.equal(await page.evaluate(()=>window.mxCadBenchmark.document().entities[0].trueColor),0x123456);const geometry=await page.evaluate(()=>window.mxCadBenchmark.document().entities.map(e=>e.startPoint));assert.deepEqual(geometry.map(p=>p.x),[340000,340040]);assert.ok(geometry.every(p=>p.y===8400000&&p.z===5000));const saved=await save(app,page,'synthetic-project.mxproject');const manifest=JSON.parse(await fs.readFile(saved,'utf8'));assert.equal(manifest.entries.length,2);assert.equal(manifest.entries[0].color,'#00ffff');assert.equal(manifest.entries[0].state.drawings.length,1);assert.equal(manifest.combined,true);await createTemporaryProject(page);await page.locator('#project-input').setInputFiles(saved);await expect.poll(()=>page.evaluate(()=>!!window.mxCadBenchmark.document()?.metadata.mxProjectComposite)).toBe(true);await select(page,'plan-a.dxf');await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.document().entities[0].trueColor)).toBe(0x123456);assert.deepEqual(errors,[]);}finally{await app.close();}});
test('project switches CAD, block filters and legends, and BIM visibility without losing their state',{timeout:180000},async()=>{await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/project-blocks.dm',makeDm({rotated:true}));const app=await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});try{const page=await app.firstWindow();await page.setViewportSize({width:1500,height:1000});await page.locator('#file-input').setInputFiles('test-results/project-blocks.dm');await page.locator('#busy').waitFor({state:'hidden'});await page.getByLabel('Representación',{exact:true}).selectOption('Wireframe');await page.locator('.block-filters').getByRole('button',{name:'＋ Condición',exact:true}).click();const clause=page.locator('.block-filters fieldset fieldset');await clause.locator('select').nth(0).selectOption('AU');await clause.locator('select').nth(1).selectOption('>=');await clause.locator('input[type=number]').fill('2');await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();await expect(page.locator('.block-counts')).toContainText('Coincidentes: 1');await page.locator('.block-library').getByRole('button',{name:'Duplicar',exact:true}).click();await page.locator('#file-input').setInputFiles('tests/fixtures/model.glb');await page.locator('#busy').waitFor({state:'hidden'});await select(page,'model.glb');const visible=page.locator('#bim-elements input[type=checkbox]').first();await visible.uncheck();await page.locator('#file-input').setInputFiles('tests/fixtures/layouts.dxf');await page.locator('#busy').waitFor({state:'hidden'});await select(page,'project-blocks.dm');await expect(page.locator('.block-counts')).toContainText('Coincidentes: 1');await expect(page.locator('.block-library select option')).toHaveCount(2);await expect(page.getByLabel('Representación',{exact:true})).toHaveValue('Wireframe');const saved=await save(app,page,'synthetic-mixed.mxproject');await createTemporaryProject(page);await page.locator('#project-input').setInputFiles(saved);await expect(page.locator('.block-counts')).toContainText('Coincidentes: 1');await select(page,'model.glb');await expect(page.locator('#bim-elements input[type=checkbox]').first()).not.toBeChecked();await select(page,'layouts.dxf');await page.getByRole('tab',{name:'A3-Civil',exact:true}).click();await select(page,'model.glb');await select(page,'layouts.dxf');await expect(page.getByRole('tab',{name:'A3-Civil',exact:true})).toHaveAttribute('aria-selected','true');}finally{await app.close();}});

test('project toolbar opens, saves and replaces a project only after confirmation', {timeout: 90000}, async () => {
 const browser = process.env.MX_BLOCK_BROWSER ? await chromium.launch({
  executablePath: process.env.MX_BLOCK_BROWSER,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage']
 }) : undefined;
 const app = browser ? undefined : await electron.launch({
  args: ['.', '--enable-unsafe-swiftshader'], env: {...process.env, MX_CAD_TEST: '1'}
 });
 try {
  const page = browser ? await browser.newPage() : await app.firstWindow();
  if (browser) await page.goto(process.env.MX_DWG_URL ?? 'http://127.0.0.1:4173/');
  await page.setViewportSize({width: 1500, height: 1000});
  const saveButton = page.locator('#save-project-top');
  const tree = page.locator('#project-tree');
  const confirm = page.locator('#new-project-dialog');
  const upload = async name => {
   const choosing = page.waitForEvent('filechooser');
   await projectAction(page, '#open');
   await (await choosing).setFiles({name, mimeType:'application/dxf', buffer:dxf(350000)});
  };
  await expect(saveButton).toBeDisabled();
  await upload('primer-plano.dxf');
  await expect(tree).toContainText('primer-plano.dxf');
  await expect(saveButton).toBeEnabled();

  await projectAction(page, '#clear');
  await expect(confirm.getByRole('heading')).toHaveText('Nuevo proyecto');
  const confirmSave = confirm.getByRole('button', {name: 'Guardar proyecto', exact: true});
  let projectPath;
  if (app) {
   projectPath = await save(app, page, 'toolbar-project.mxproject', confirmSave);
  } else {
   const downloaded = page.waitForEvent('download');
   await downloadProject(page, () => confirmSave.click(), 'Obra Norte');
   const download = await downloaded;
   assert.equal(download.suggestedFilename(), 'Obra Norte.mxproject');
   projectPath = await download.path();
  }
  await expect(tree).toContainText('primer-plano.dxf');
  await confirm.getByRole('button', {name: 'Ya guardé · Continuar'}).click();
  await page.locator('#create-temporary-project').click();
  await expect(saveButton).toBeDisabled();

  await upload('otro-plano.dxf');
  await expect(tree).toContainText('otro-plano.dxf');
  await expect(saveButton).toBeEnabled();
  await page.evaluate(()=>Object.defineProperty(window,'showOpenFilePicker',{configurable:true,value:undefined}));
  const chooseProject = async () => {
   const choosing = page.waitForEvent('filechooser');
   await projectAction(page, '#open-project-top');
   await (await choosing).setFiles({
    name: 'guardado.mxproject', mimeType: 'application/json', buffer: await fs.readFile(projectPath)
   });
  };
  await chooseProject();
  await expect(confirm.getByRole('heading')).toHaveText('Abrir proyecto');
  await confirm.getByRole('button', {name: 'Cancelar'}).click();
  await expect(tree).toContainText('otro-plano.dxf');
  await chooseProject();
  await confirm.getByRole('button', {name: 'Descartar cambios'}).click();
  await expect(tree).toContainText('primer-plano.dxf');
  await expect(tree).not.toContainText('otro-plano.dxf');
  await page.evaluate(() => {
   Object.defineProperty(window, 'showSaveFilePicker', {configurable:true, value:async options => {
    window.newProjectSuggestedName = options.suggestedName;
    if (!window.acceptNewProject) throw new DOMException('Cancelled', 'AbortError');
    return {name:options.suggestedName, async createWritable() {
     return {async write(text) {window.savedEmptyProject = JSON.parse(text);}, async close() {}, async abort() {}};
    }};
   }});
  });
  const createNamedProject = async () => {
   await projectAction(page, '#clear');
   await page.getByLabel('Nombre del proyecto', {exact:true}).fill('Plan Norte');
   await page.getByRole('button', {name:'Crear y guardar…'}).click();
  };
  await createNamedProject();
  await expect.poll(() => page.evaluate(() => window.newProjectSuggestedName)).toBe('Plan Norte.mxproject');
  await expect(tree).toContainText('primer-plano.dxf');
  await page.evaluate(() => { window.acceptNewProject = true; });
  await createNamedProject();
  await expect.poll(() => page.evaluate(() => window.savedEmptyProject?.entries)).toEqual([]);
  await expect(tree).not.toContainText('primer-plano.dxf');
  if(browser){
   await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:undefined}));
   const initial=page.waitForEvent('download');
   await createNamedProject();
   assert.equal((await initial).suggestedFilename(),'Plan Norte.mxproject');
   await upload('plano-nuevo.dxf');
   await expect(tree).toContainText('plano-nuevo.dxf');
   await expect(saveButton).toBeEnabled();
   const repeated=page.waitForEvent('download');
   await projectAction(page,'#save-project-top');
   assert.equal((await repeated).suggestedFilename(),'Plan Norte.mxproject');
   await expect(page.locator('#save-project-dialog')).toBeHidden();
  }
 } finally {
  await browser?.close();
  await app?.close();
 }
});

test('saving four points updates the file selected when the project was created', {timeout:90000}, async () => {
 const browser = process.env.MX_BLOCK_BROWSER ? await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,
  args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']
 }) : undefined;
 const app = browser ? undefined : await electron.launch({args:['.','--enable-unsafe-swiftshader']});
 try {
  const page = browser ? await browser.newPage({viewport:{width:1500,height:950}}) : await app.firstWindow();
  if (browser) await page.goto(process.env.MX_DWG_URL ?? 'http://127.0.0.1:4173/');
  await page.evaluate(() => {
   window.pickerCalls = [];
   window.savedVersions = [];
   window.showSaveFilePicker = async options => {
    window.pickerCalls.push(options.suggestedName);
    if (window.pickerCalls.length > 1) throw new DOMException('Cancelled', 'AbortError');
    return {name:'Cuatro puntos.mxproject', async createWritable() {
     return {async write(text) {window.savedVersions.push(JSON.parse(text));}, async close() {}, async abort() {}};
    }};
   };
  });
  await projectAction(page, '#clear');
  await page.getByLabel('Nombre del proyecto', {exact:true}).fill('Cuatro puntos');
  await page.getByRole('button', {name:'Crear y guardar…'}).click();
  await expect.poll(() => page.evaluate(() => window.savedVersions[0]?.entries)).toEqual([]);
  await page.locator('#draw-menu').hover();
  await page.locator('#draw-point').click();
  for (let index = 0; index < 4; index++) {
   await page.locator('#draw-menu').hover();
   await page.locator('#draw-coordinates').click();
   for (const [axis, value] of Object.entries({x0:10 + index,y0:20 + index,z0:3})) {
    await page.locator(`[name="${axis}"]`).fill(String(value));
   }
   await page.locator('#draft-coordinates button[type=submit]').click();
  }
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  await projectAction(page, '#save-project-top');
  await expect.poll(() => page.evaluate(() => window.savedVersions[1]?.ui.drawings[0].entities.length)).toBe(4);
  await expect(page.locator('#notice')).toContainText('Cuatro puntos.mxproject');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.savedVersions.length)).toBe(3);
  assert.deepEqual(await page.evaluate(() => window.pickerCalls), ['Cuatro puntos.mxproject']);
  await expect(page.locator('#save-project-dialog')).toBeHidden();
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  const savedProject=await page.evaluate(()=>JSON.stringify(window.savedVersions.at(-1)));
  await page.reload();
  await page.evaluate(text=>{
   window.savePickerCalls=0;
   window.showSaveFilePicker=async()=>{window.savePickerCalls++;throw new DOMException('Unexpected picker','AbortError');};
   window.showOpenFilePicker=async()=>[{
    name:'Cuatro puntos.mxproject',
    async getFile(){return new File([text],this.name);},
    async requestPermission(options){window.writePermissionMode=options.mode;return 'granted';},
    async createWritable(){
     return {async write(data){window.updatedProject=JSON.parse(data);},async close(){},async abort(){}};
    }
   }];
  },savedProject);
  await projectAction(page,'#open-project-top');
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  await projectAction(page,'#save-project-top');
  await expect.poll(()=>page.evaluate(()=>window.updatedProject?.ui.drawings[0].entities.length)).toBe(4);
  assert.deepEqual(await page.evaluate(()=>[window.savePickerCalls,window.writePermissionMode]),[0,'readwrite']);
 } finally {
  await browser?.close();
  await app?.close();
 }
});

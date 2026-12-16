import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect,_electron as electron} from '@playwright/test';
import {makeDm} from '../scripts/block-fixture.mjs';
test('201 modelos, detalle, descarga de geometría, cambio de activo y recuperación',{timeout:150000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  await page.setViewportSize({width:1500,height:950});
  page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4180/')+'?benchmark=1');
  const files=Array.from({length:201},(_,i)=>({name:'m'+i+'.dm',mimeType:'application/octet-stream',buffer:makeDm({rows:i===1?6000:3})}));
  await page.setInputFiles('#file-input',files);
  const ready=async name=>page.waitForFunction(n=>{
   const v=window.mxCadBenchmark.blocks();
   return v?.name===n&&v.layers.size===200&&!document.querySelector('#busy:not([hidden])');
  },name,{timeout:45000});
  await ready('m0');
  assert.equal(await page.evaluate(()=>window.mxCadBenchmark.blocks().sceneBlockCount()),6600);
  const detail=async zoom=>page.evaluate(z=>{
   const v=window.mxCadBenchmark.blocks(),l=[...v.layers.values()][0];
   v.camera.zoom=z;v.camera.updateProjectionMatrix();v.render();
   return [l.dots.visible,l.cubes.visible];
  },zoom);
  assert.deepEqual(await detail(.0001),[true,false]);
  assert.deepEqual(await detail(100000),[false,true]);
  await detail(1);
  const visible=page.getByLabel('Mostrar archivo m1.dm',{exact:true});
  const count=()=>page.evaluate(()=>[...window.mxCadBenchmark.blocks().layers.values()][0].group.children.length);
  await visible.uncheck();await expect.poll(count).toBe(0);
  await visible.check();await expect.poll(count).toBe(2);
  await page.getByRole('button',{name:'▣ m200.dm',exact:true}).click();
  await page.getByText('Activar para filtros, leyenda y estadística',{exact:true}).click();
  await ready('m200');
  await page.locator('#block-menu summary').hover();
  await page.locator('[data-block-tool="stats"]').click();
  await expect(page.locator('.block-statistics tbody tr')).toHaveCount(9);
  await page.waitForTimeout(900);
  await expect(page.locator('#local-session')).toHaveText('Sesión guardada localmente');
  await page.reload();await ready('m200');
  assert.equal(await page.evaluate(()=>window.mxCadBenchmark.blocks().sceneBlockCount()),6600);
  assert.deepEqual(errors,[]);
 }finally{await (browser??app).close();}
});

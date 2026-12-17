import {test} from 'node:test';
import {chromium,expect,_electron as electron} from '@playwright/test';
for(const surfacesOnly of [false,true])
test((surfacesOnly?'Dos DXF indexados':'DXF indexado y DWG')+' comparten escena, visibilidad independiente y sesión',{timeout:150000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  await page.setViewportSize({width:1450,height:900});
  if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4484/mx-cad/')+'?benchmark=1');
  if(!surfacesOnly){
  await page.setInputFiles('#file-input','tests/fixtures/HatchG.dwg');
  await page.waitForSelector('#project-tree .file-branch summary',{timeout:45000});
  await page.waitForSelector('#busy',{state:'hidden'});
  }
  await page.evaluate(only=>{
   const padding=new Blob(['999\n'+'a'.repeat(65531)+'\n']);
   const face=[0,'SECTION',2,'ENTITIES',0,'3DFACE',8,'pit',10,100,20,100,30,10,11,120,21,100,31,10,12,110,22,120,32,11,0,'ENDSEC',0,'EOF',''];
   const file=new File([...Array(1024).fill(padding),face.join('\n')],'terreno.dxf');
   const dt=new DataTransfer();dt.items.add(file);
   if(only)dt.items.add(new File([file],'segundo.dxf'));
   const input=document.querySelector('#file-input');input.files=dt.files;input.dispatchEvent(new Event('change'));
  },surfacesOnly);
  const state=()=>page.evaluate(only=>{
   const c=window.mxCadBenchmark.cad3D(),terrain=c&&[...c.terrain.values()][0];
   return [terrain?.group.visible,only?c?.terrain.size===2:c?.surfaces.length+c?.lineSources.length>0,terrain?.meshes[0]?.geometry.index.count];
  },surfacesOnly);
  await expect.poll(state,{timeout:35000}).toEqual([true,true,3]);
  const toggle=page.getByLabel('Mostrar archivo terreno.dxf',{exact:true});
  await toggle.uncheck();await expect.poll(state).toEqual([false,true,3]);
  await toggle.check();await expect.poll(state).toEqual([true,true,3]);
  await page.waitForTimeout(1000);
  await expect(page.locator('#local-session')).toHaveText('Sesión guardada localmente',{timeout:20000});
  await page.reload();
  await expect.poll(state,{timeout:45000}).toEqual([true,true,3]);
 }finally{await (browser??app).close();}
});

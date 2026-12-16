import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect,_electron as electron} from '@playwright/test';
import {zipSync,strToU8} from 'fflate';
import {makeDm} from '../scripts/block-fixture.mjs';

test('ZIP con dos mallas y dos modelos de bloques, visibilidad, restauración y retiro',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1450,height:900});
  page.setDefaultTimeout(15000);
  if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4180/')+'?benchmark=1');
  const files={'a.dm':makeDm(),'b.dm':makeDm({rotated:true})};
  for(const [id,x] of [['pit',10],['suelo',20]]){
   files[id+'.pt']=strToU8('PID XP YP ZP\n1 '+x+' 0 0\n2 0 1 0\n3 0 0 1');
   files[id+'.tr']=strToU8('PID1 PID2 PID3\n1 2 3');
  }
  await page.setInputFiles('#file-input',{name:'grupo.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync(files))});
  const layers=()=>page.evaluate(()=>[...window.mxCadBenchmark.blocks()?.layers?.values()??[]].map(l=>[l.entry.file.name,l.group.visible,l.group.parent!==null]));
  const ready=async n=>expect.poll(async()=>(await layers()).length,{timeout:20000}).toBe(n);
  await ready(3);
  assert.ok((await layers()).every(l=>l[1]&&l[2]));
  const check=page.getByLabel('Mostrar archivo pit.tr.dxf',{exact:true});
  await check.uncheck();
  await expect.poll(async()=>(await layers()).filter(l=>l[1]).length).toBe(2);
  await page.waitForTimeout(900);
  await expect(page.locator('#local-session')).toHaveText('Sesión guardada localmente');
  await page.reload();await ready(3);await expect(check).not.toBeChecked();
  await check.check();
  const remove=async name=>{
   await page.locator('#project-tree').getByRole('button',{name:'▣ '+name,exact:true}).click({button:'right'});
   await page.locator('#file-actions').getByText('Quitar del proyecto').click();
  };
  await remove('pit.tr.dxf');await ready(2);
  await remove('a.dm');await ready(1);
  assert.deepEqual(await layers(),[['suelo.tr.dxf',true,true]]);
  await remove('b.dm');
  await expect(page.locator('#project-tree .file-branch')).toHaveCount(1);
  await page.setInputFiles('#file-input',{name:'otra.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync({'otra.pt':files['pit.pt'],'otra.tr':files['pit.tr']}))});
  await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.model()?.sources?.size)).toBe(2);
  assert.deepEqual(errors,[]);
 }finally{await (browser??app).close();}
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measureMesh} from '../src/mesh-measure.ts';
import {chromium,expect,_electron as electron} from '@playwright/test';

test('volumen en coordenadas mineras, caras abiertas e inconsistentes',()=>{
 const xyz=[0,0,0,3,0,0,0,4,0,0,0,5].map(x=>x+9000000);
 const f=[0,2,1,0,1,3,0,3,2,1,2,3];
 const calc=faces=>measureMesh([{xyz,faces:[faces]}]);
 assert.equal(calc(f).volume,10);
 assert.equal(calc(f.slice(3)).volume,undefined);
 assert.equal(calc([...f,0,2,1]).volume,undefined);
 assert.equal(calc([0,1,2,...f.slice(3)]).volume,undefined);
});
const file=(name,data)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(data)});
for(const solid of [false,true])test(solid?'tetraedro Datamine':'dimensiones de línea DXF',async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1450,height:900});
  if(browser)await page.goto(process.env.MX_DWG_URL);
  const data=solid?[file('tet.pt','PID XP YP ZP\n1 0 0 0\n2 3 0 0\n3 0 4 0\n4 0 0 5'),file('tet.tr','PID1 PID2 PID3\n1 3 2\n1 2 4\n1 4 3\n2 3 4')]:file('line.dxf',[0,'SECTION',2,'ENTITIES',0,'LINE',8,'0',10,100,20,200,30,50,11,103,21,204,31,55,0,'ENDSEC',0,'EOF',''].join('\n'));
  await page.setInputFiles('#file-input',data);
  const props=page.locator('.file-geometry');
  await page.locator('#project-tree .file-branch summary button').first().click({timeout:10000});
  await expect(props).toBeVisible();
  await props.getByLabel('Decimales').fill('2');
  if(solid){
   await expect(props).toContainText('Volumen 10.00');
   for(const mode of ['wire','gloss','edges'])await props.locator('select').selectOption(mode);
   await props.getByLabel('Transparencia').fill('25');
  }else{
   await expect(props).toContainText('45.00° · 100.00 %');
   await expect(props).toContainText('Longitud 3D 7.07');
   await page.evaluate(()=>{
    const ctx=CanvasRenderingContext2D.prototype,stroke=ctx.stroke;
    window.widths=[];
    ctx.stroke=function(...args){window.widths.push(this.lineWidth);return stroke.apply(this,args);};
   });
   await props.getByLabel(/Grosor/).fill('6');
   await expect.poll(()=>page.evaluate(()=>window.widths.includes(6))).toBe(true);
  }
  await expect(page.locator('#local-session')).toHaveText('Sesión guardada localmente');
  await page.waitForTimeout(750);
  await page.reload();
  await expect(props).toBeVisible({timeout:10000});
  await expect(props.getByLabel('Decimales')).toHaveValue('2');
  if(solid)await expect(props.locator('select')).toHaveValue('edges');
  else await expect(props.getByLabel(/Grosor/)).toHaveValue('6');
  assert.deepEqual(errors,[]);
 }finally{await (browser??app).close();}
});

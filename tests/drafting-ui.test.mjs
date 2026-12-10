import {projectAction,downloadProject} from './project-actions.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {_electron as electron,chromium,expect} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';import path from 'node:path';
async function downloadText(app,page,selector,name){if(!app){const wait=page.waitForEvent('download');await (selector === '#save-project-top' ? downloadProject(page, () => projectAction(page, selector), name) : page.locator(selector).click());return readFile(await (await wait).path(),'utf8');}await mkdir('test-results',{recursive:true});const target=path.resolve('test-results/'+name);await app.evaluate(({session},target)=>{global.__draftSaved=false;session.defaultSession.once('will-download',(_e,item)=>{item.setSavePath(target);item.once('done',(_e,state)=>global.__draftSaved=state==='completed');});},target);await (selector === '#save-project-top' ? downloadProject(page, () => projectAction(page, selector), name) : page.locator(selector).click());await expect.poll(()=>app.evaluate(()=>global.__draftSaved)).toBe(true);return readFile(target,'utf8');}

test('drawing files, coordinates, selection, DXF and self-contained project round trip',{timeout:120000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{const page=browser?await browser.newPage({viewport:{width:1500,height:950}}):await app.firstWindow();if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');else await page.setViewportSize({width:1500,height:950});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.locator('#draw-menu').hover();await page.locator('#draw-point').click();await page.locator('#draw-menu').hover();await page.locator('#draw-coordinates').click();for(const [name,value]of Object.entries({x0:10,y0:20,z0:3}))await page.locator(`[name="${name}"]`).fill(String(value));await page.locator('#draft-coordinates button[type=submit]').click();await expect(page.locator('#draft-properties')).toContainText('Punto');await expect(page.locator('#drawing-files')).toContainText('(1)');
 await page.keyboard.press('Escape');await page.locator('#draw-menu').hover();await page.locator('#draw-line').click();await page.locator('#draw-menu').hover();await page.locator('#draw-coordinates').click();for(const [name,value]of Object.entries({x0:10,y0:20,z0:3,x1:13,y1:24,z1:3}))await page.locator(`[name="${name}"]`).fill(String(value));await page.locator('#draft-coordinates button[type=submit]').click();await expect(page.locator('#draft-properties')).toContainText('Longitud 3D: 5');await page.keyboard.press('Escape');
 const raw=await downloadText(app,page,'#save-project-top','draft-only.mxproject'),p=JSON.parse(raw);assert.equal(p.ui.drawings[0].entities.length,2);assert.equal(p.ui.drawings[0].entities[1].points[1].x,13);assert.deepEqual(p.ui.drawings[0].entities.map(entity=>entity.color),['#007FFF','#007FFF']);
 await page.reload();await page.locator('#project-input').setInputFiles({name:'drawing.mxproject',mimeType:'application/json',buffer:Buffer.from(raw)});await expect(page.locator('#drawing-files')).toContainText('(2)');await page.locator('#drawing-files button').click();await expect(page.locator('#draft-properties')).toContainText('Archivo de dibujo');const dxf=await downloadText(app,page,'#draft-file-download','draft-only.dxf');assert.match(dxf,/0\nPOINT\n/);assert.match(dxf,/0\nLINE\n/);assert.equal((dxf.match(/\n420\n32767\n/g)??[]).length,2);
 // Loaded CAD data must survive independently of any original disk path.
 const fixture=Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n30\n0\n11\n50\n21\n50\n31\n0\n0\nENDSEC\n0\nEOF\n');await expect(page.locator('#open')).toBeEnabled();await page.locator('#file-input').setInputFiles({name:'source.dxf',mimeType:'application/dxf',buffer:fixture});await expect(page.locator('#open')).toBeEnabled();await expect(page.locator('#project-tree')).toContainText('source.dxf');const raw2=await downloadText(app,page,'#save-project-top','draft-source.mxproject'),p2=JSON.parse(raw2);assert.equal(Buffer.from(p2.assets[0].data,'base64').toString(),fixture.toString());assert.equal(p2.ui.drawings[0].entities.length,2);await page.reload();await page.locator('#project-input').setInputFiles({name:'full.mxproject',mimeType:'application/json',buffer:Buffer.from(raw2)});await expect(page.locator('#project-tree')).toContainText('source.dxf');await expect(page.locator('#drawing-files')).toContainText('(2)');await expect(page.locator('#open')).toBeEnabled();const point=await page.locator('.draft-overlay:not(.draft-aids) circle').boundingBox();await page.locator('#drawing-files button').first().click();await page.locator('#draw-menu').hover();await page.locator('#draw-line').click();await expect(page.locator('#snap-point')).toHaveAttribute('aria-pressed','true');
 const x=point.x+point.width/2,y=point.y+point.height/2;
 await page.mouse.move(x+5,y+4);
 await expect(page.locator('[data-snap-marker="point"]')).toBeVisible();
 await page.mouse.click(x+5,y+4);
 await page.mouse.move(x+45,y+45);
 await expect(page.locator('[data-snap-marker="point"]')).toHaveCount(0);
 await page.mouse.click(x+45,y+45);
 await expect(page.locator('#drawing-files')).toContainText('(3)');
 const snapped=JSON.parse(await downloadText(app,page,'#save-project-top','draft-snap.mxproject')).ui.drawings[0].entities[2];
 assert.deepEqual(snapped.points[0],{x:10,y:20,z:3});
 assert.notDeepEqual(snapped.points[1],snapped.points[0]);
 assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();}
});

test('3D face drawing preserves elevation, supports click points and selects properties',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{const page=browser?await browser.newPage({viewport:{width:1500,height:950}}):await app.firstWindow();if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');else await page.setViewportSize({width:1500,height:950});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const out=[0,'SECTION',2,'ENTITIES'];for(const face of [[[0,0,0],[10,0,0],[0,10,0]],[[0,0,0],[0,0,10],[10,0,0]],[[0,0,0],[0,10,0],[0,0,10]],[[10,0,0],[0,0,10],[0,10,0]]]){out.push(0,'3DFACE',8,'0');face.concat([face[2]]).forEach((p,i)=>out.push(10+i,p[0]+350000,20+i,p[1]+8400000,30+i,p[2]+4500));}out.push(0,'ENDSEC',0,'EOF');await page.locator('#file-input').setInputFiles({name:'solid.dxf',mimeType:'application/dxf',buffer:Buffer.from(out.join('\n')+'\n')});await expect(page.locator('#viewer-3d')).toBeVisible();await expect(page.locator('#open')).toBeEnabled();
 await page.locator('#draw-menu').hover();await page.locator('#draw-point').click();await page.locator('#draft-snap-face').click();await expect(page.locator('#snap-point')).toHaveAttribute('aria-pressed','false');await page.mouse.move(10,200);const canvas=page.locator('#viewer-3d canvas'),box=await canvas.boundingBox();const hit=await page.evaluate(()=>window.mxCadBenchmark.cad3D().draftProject({x:350003,y:8400003,z:4504}));await page.mouse.click(hit.x,hit.y);await expect(page.locator('#drawing-files')).toContainText('(1)');await expect(page.locator('#draft-properties')).toContainText('Elevación 45');await page.keyboard.press('Escape');const circle=page.locator('.draft-overlay:not(.draft-aids) circle');await circle.click();await expect(page.locator('#draft-properties')).toContainText('Punto');
 const raw=await downloadText(app,page,'#save-project-top','draft-solid.mxproject');const p=JSON.parse(raw),v=p.ui.drawings[0].entities[0].points[0];assert.ok(v.x>=350000&&v.x<=350010);assert.ok(v.y>=8400000&&v.y<=8400010);assert.ok(v.z>=4500&&v.z<=4510);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();}
});

test('DXF selection excludes other entities and visible scope excludes hidden drawing files',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try{
  const page=browser?await browser.newPage({viewport:{width:1500,height:950}}):await app.firstWindow();
  if(browser)await page.goto((process.env.MX_DWG_URL??'http://127.0.0.1:4173/')+'?benchmark=1');
  else await page.setViewportSize({width:1500,height:950});
  const base={x:0,y:0,z:30};
  const drawings=[
   {id:'active',name:'Activo.dxf',visible:true,entities:[
    {id:'p',type:'POINT',points:[base],color:'#123456'},
    {id:'l',type:'LINE',points:[{x:30,y:-20,z:40},{x:55,y:-40,z:45}],lineweight:35}]},
   {id:'hidden',name:'Oculto.dxf',visible:false,entities:[{id:'h',type:'POINT',points:[base]}]}
  ];
  const project={format:'mx-cad-project',version:2,entries:[],assets:[],ui:{drawings,activeDrawing:'active'}};
  await page.locator('#project-input').setInputFiles({name:'scopes.mxproject',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await expect(page.locator('#drawing-files')).toContainText('Activo · Activo.dxf');
  const point=page.locator('.draft-overlay:not(.draft-aids) circle');
  await point.click();
  await page.locator('#dxf-menu summary').click();await page.locator('#dxf-selection').click();
  const modal=page.locator('dialog[open]');
  await expect(modal).toContainText('1 entidades');
  const {default:DxfParser}=await import('dxf-parser');
  const selection=new DxfParser().parseSync(await downloadText(app,page,'dialog[open] button[value=export]','scope-selection.dxf'));
  assert.deepEqual(selection.entities.map(e=>e.type),['POINT']);
  assert.deepEqual(selection.entities[0].position,base);
  assert.equal(selection.entities[0].color,0x123456);
  await page.locator('#dxf-menu summary').click();await page.locator('#dxf-visible').click();
  await expect(modal).toContainText('2 entidades');
  await expect(modal).not.toContainText('Oculto.dxf');
  const visible=new DxfParser().parseSync(await downloadText(app,page,'dialog[open] button[value=export]','scope-visible.dxf'));
  assert.deepEqual(visible.entities.map(e=>e.type),['POINT','LINE']);
  assert.equal(visible.entities[1].lineweight,35);
 }finally{await browser?.close();await app?.close();}
});

test('figures support pasted coordinates, editable dimensions, mouse vertices and DXF export', {timeout:90000}, async () => {
 const browser = process.env.MX_BLOCK_BROWSER ? await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']
 }) : undefined;
 const app = browser ? undefined : await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try {
  const page = browser ? await browser.newPage({viewport:{width:1500,height:950}}) : await app.firstWindow();
  if(browser) await page.goto(process.env.MX_DWG_URL ?? 'http://127.0.0.1:4173/');
  const choose = async type => {
   await page.locator('#draw-menu').hover();
   await page.locator(`[data-draft-shape="${type}"]`).click();
  };
  const openCoordinates = async () => {
   await page.locator('#draw-menu').hover();
   await page.locator('#draw-coordinates').click();
  };
  const dialog = page.locator('#draft-coordinates');
  const submit = () => dialog.locator('[type=submit]').click();
  const properties = page.locator('#draft-properties');
  await choose('POLYGON');
  await openCoordinates();
  await dialog.locator('textarea').fill('1,5\t2\t3\n7\t2\t3\n4\t8\t3');
  await submit();
  await expect(properties.getByRole('heading')).toHaveText('Polígono');
  await expect(properties).toContainText(/Área en XY: 16[.,]500/);
  await choose('CIRCLE');
  await openCoordinates();
  await dialog.locator('textarea').fill('3;4;5');
  await dialog.getByRole('button',{name:'Aplicar coordenadas pegadas'}).click();
  await dialog.locator('[name=dimension]').fill('10');
  await submit();
  await properties.getByRole('button',{name:'Editar coordenadas y medidas…'}).click();
  await expect(dialog.locator('[name=dimension]')).toHaveValue('10');
  await dialog.locator('[name=dimension]').fill('12');
  await submit();
  await expect(properties).toContainText('Radio: 12');
  await choose('SPHERE');
  await openCoordinates();
  await dialog.locator('textarea').fill('30 40 50');
  await dialog.getByRole('button',{name:'Aplicar coordenadas pegadas'}).click();
  await dialog.locator('[name=dimension]').fill('20');
  await submit();
  await expect(properties).toContainText('Diámetro: 20');
  const gpu=page.locator('#viewer-3d canvas');
  await expect(gpu).toBeVisible();
  await expect.poll(()=>gpu.evaluate(canvas=>{
   const gl=canvas.getContext('webgl2');
   const sphere=document.querySelector('.draft-overlay:not(.draft-aids) ellipse');
   if(!gl||!sphere)return 0;
   const relativeY=sphere.cy.baseVal.value/sphere.ownerSVGElement.viewBox.baseVal.height;
   const row=Math.floor(canvas.height*(1-relativeY));
   const pixels=new Uint8Array(4*canvas.width);
   gl.readPixels(0,row,canvas.width,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   const shades=new Set();
   for(let index=0;index<pixels.length;index+=4)if(pixels[index+2]>pixels[index]+45)shades.add(pixels[index+2]);
   return shades.size;
  })).toBeGreaterThan(10);
  await page.locator('#nav-top').click();
  await expect(gpu).toBeHidden();
  await expect(page.locator('.draft-overlay:not(.draft-aids) radialGradient stop[offset="48%"]')).toHaveAttribute('stop-color','#007FFF');
  await choose('POLYGON');
  const view = await page.locator('#viewport').boundingBox();
  for (const [x,y] of [[.35,.35],[.6,.35],[.5,.65]]) await page.mouse.click(view.x+view.width*x,view.y+view.height*y);
  await page.mouse.click(view.x+view.width*.65,view.y+view.height*.65,{button:'right'});
  await expect(properties).toContainText('Área en XY:');
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  await page.keyboard.press('Escape');
  const selection = page.locator('.draft-aids polyline[stroke="#d00000"]');
  await expect(selection).toHaveCount(0);
  await page.mouse.click(view.x+view.width*.475,view.y+view.height*.35);
  await expect(selection).toHaveCount(1);
  await expect(page.locator('.draft-overlay:not(.draft-aids) polyline[stroke="#007FFF"]').last()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(selection).toHaveCount(0);
  await choose('RECTANGLE');
  for(const [x,y] of [[.22,.5],[.32,.68]]) await page.mouse.click(view.x+view.width*x,view.y+view.height*y);
  await expect(properties.getByRole('heading')).toHaveText('Rectángulo');
  await page.keyboard.press('Escape');
  await page.mouse.click(view.x+view.width*.27,view.y+view.height*.5);
  await expect(properties.getByRole('heading')).toHaveText('Rectángulo');
  await expect(selection).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  await expect(selection).toHaveCount(0);
  await page.locator('#draft-undo').click();
  await expect(page.locator('#drawing-files')).toContainText('(5)');
  await page.locator('#draft-redo').click();
  await expect(page.locator('#drawing-files')).toContainText('(4)');
  await page.locator('#draft-undo').click();
  await expect(page.locator('#drawing-files')).toContainText('(5)');
  const raw=await downloadText(app,page,'#save-project-top','figuras.mxproject');
  const project=JSON.parse(raw);
  const [polygon,circle,sphere,mousePolygon]=project.ui.drawings[0].entities;
  assert.equal(polygon.points[0].x,1.5);
  assert.deepEqual(circle.points,[{x:3,y:4,z:5},{x:15,y:4,z:5}]);
  assert.deepEqual(sphere.points,[{x:30,y:40,z:50},{x:40,y:40,z:50}]);
  assert.equal(mousePolygon.points.length,3);
  await page.reload();
  await page.locator('#project-input').setInputFiles({name:'figuras.mxproject',mimeType:'application/json',buffer:Buffer.from(raw)});
  await expect(page.locator('#drawing-files')).toContainText('(5)');
  await page.locator('#drawing-files button').first().click();
  const dxf=await downloadText(app,page,'#draft-file-download','figuras.dxf');
  assert.match(dxf,/0\nCIRCLE\n[\s\S]*?40\n12\n/);
  assert.equal((dxf.match(/\nAcDbPolyline\n90\n3\n70\n1\n/g)??[]).length,2);
 } finally {
  await browser?.close();
  await app?.close();
 }
});

test('cube, cylinder and cone render as shaded solids and keep their edited dimensions', {timeout:90000}, async () => {
 const browser = process.env.MX_BLOCK_BROWSER ? await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']
 }) : undefined;
 const app = browser ? undefined : await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1',MX_CAD_BENCHMARK:'1'}});
 try {
  const page = browser ? await browser.newPage({viewport:{width:1500,height:950}}) : await app.firstWindow();
  if(browser) await page.goto((process.env.MX_DWG_URL ?? 'http://127.0.0.1:4173/')+'?benchmark=1');
  const dialog=page.locator('#draft-coordinates');
  for(const [type,x,size,height] of [['CUBE',-30,12,0],['CYLINDER',0,6,14],['CONE',30,7,18]]){
   await page.locator('#draw-menu').hover();
   await page.locator(`[data-draft-shape="${type}"]`).click();
   await page.locator('#draw-menu').hover();
   await page.locator('#draw-coordinates').click();
   await dialog.locator('[name=x0]').fill(String(x));
   await dialog.locator('[name=y0]').fill('0');
   await dialog.locator('[name=dimension]').fill(String(size));
   if(height)await dialog.locator('[name=height]').fill(String(height));
   await dialog.locator('[type=submit]').click();
   await expect(page.locator('#viewer-3d canvas')).toBeVisible();
  }
  await expect.poll(()=>page.evaluate(()=>window.mxCadBenchmark.cad3D()?.metrics.drawCalls)).toBe(3);
  await page.keyboard.press('Escape');
  await page.locator('#tool-select').click();
  const center=await page.evaluate(()=>window.mxCadBenchmark.cad3D().draftProject({x:0,y:0,z:7}));
  await page.mouse.click(center.x,center.y);
  const properties=page.locator('#draft-properties');
  await expect(properties.getByRole('heading')).toHaveText('Cilindro');
  await properties.getByRole('button',{name:'Editar coordenadas y medidas…'}).click();
  await expect(dialog.locator('[name=height]')).toHaveValue('14');
  await dialog.locator('[name=height]').fill('20');
  await dialog.locator('[type=submit]').click();
  await expect(properties).toContainText('Altura: 20');
  const data=JSON.parse(await downloadText(app,page,'#save-project-top','solidos.mxproject'));
  assert.deepEqual(data.ui.drawings[0].entities.map(entity=>entity.type),['CUBE','CYLINDER','CONE']);
  assert.equal(data.ui.drawings[0].entities[1].points[1].z,20);
 }finally{
  await browser?.close();
  await app?.close();
 }
});

test('orbiting fits the complete drawing when flat outlines extend far beyond a solid', {timeout:90000}, async () => {
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']
 }):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try {
  const page=browser?await browser.newPage({viewport:{width:1500,height:950}}):await app.firstWindow();
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4173/');
  const point=(x,y,z=0)=>({x:350000+x,y:8400000+y,z:4500+z});
  const drawings=[{id:'orbit',name:'Órbita.dxf',visible:true,entities:[
   {id:'outline',type:'POLYGON',points:[point(-120,-60),point(165,-35),point(130,80),point(-95,45)]},
   {id:'rectangle',type:'RECTANGLE',points:[point(147,-62),point(173,-42)]},
   {id:'sphere',type:'SPHERE',points:[point(0,0,2),point(2,0,2)]}
  ]}];
  const project={format:'mx-cad-project',version:2,entries:[],assets:[],ui:{drawings,activeDrawing:'orbit'}};
  await page.locator('#project-input').setInputFiles({name:'orbita.mxproject',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await expect(page.locator('#drawing-files')).toContainText('(3)');
  await page.locator('#nav-iso').click();
  const canvas=page.locator('#viewer-3d canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('#notice.error')).toBeHidden();
  const outlines=page.locator('.draft-overlay:not(.draft-aids) polyline');
  const allInView=()=>outlines.evaluateAll(nodes=>nodes.length===2&&nodes.every(node=>{
   if(!node.ownerSVGElement)return false;
   const box=node.getBBox(),svg=node.ownerSVGElement.viewBox.baseVal;
   return box.x>=0&&box.y>=0&&box.x+box.width<=svg.width&&box.y+box.height<=svg.height;
  }));
  await expect.poll(allInView).toBe(true);
  const first=await outlines.first().getAttribute('points');
  const view=await canvas.boundingBox();
  await page.mouse.move(view.x+view.width*.45,view.y+view.height*.45);
  await page.mouse.down();
  await page.mouse.move(view.x+view.width*.65,view.y+view.height*.65,{steps:12});
  await page.mouse.up();
  await expect.poll(()=>outlines.first().getAttribute('points')).not.toBe(first);
  await expect.poll(allInView).toBe(true);
  await page.locator('#nav-side').click();
  await expect.poll(allInView).toBe(true);
 }finally{
  await browser?.close();
  await app?.close();
 }
});

test('coordinate form chooses the figure and captures the circle center from the canvas', {timeout:90000}, async () => {
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({
  executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']
 }):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try {
  const page=browser?await browser.newPage({viewport:{width:1500,height:950}}):await app.firstWindow();
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4173/');
  const dialog=page.locator('#draft-coordinates');
  const open=async()=>{
   await page.locator('#draw-menu').hover();
   await page.locator('#draw-coordinates').click();
  };
  await open();
  const figure=dialog.getByLabel('Figura');
  await expect(figure.locator('option')).toHaveCount(10);
  await figure.selectOption('POINT');
  for(const [axis,value] of Object.entries({x:4,y:6,z:8}))await dialog.locator(`[name=${axis}0]`).fill(String(value));
  await dialog.locator('[type=submit]').click();
  const point=await page.locator('.draft-overlay:not(.draft-aids) circle').boundingBox();
  await open();
  await figure.selectOption('CIRCLE');
  await dialog.getByLabel('Trazar circunferencia por').selectOption('diameter');
  await dialog.getByLabel('Diámetro',{exact:true}).fill('20');
  const pick=dialog.getByRole('button',{name:'Marcar centro en el dibujo'});
  await pick.click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog.getByLabel('Diámetro',{exact:true})).toHaveValue('20');
  await pick.click();
  await page.mouse.click(point.x+point.width/2+3,point.y+point.height/2+2);
  await expect(dialog.locator('[name=x0]')).toHaveValue('4');
  await expect(dialog.locator('[name=y0]')).toHaveValue('6');
  await expect(dialog.locator('[name=z0]')).toHaveValue('8');
  await dialog.locator('[type=submit]').click();
  await expect(page.locator('#draft-properties')).toContainText('Radio: 10');
  await open();
  await dialog.getByLabel('Trazar circunferencia por').selectOption('edge');
  for(const [name,value] of Object.entries({x0:10,y0:20,z0:5,x1:13,y1:24,z1:5}))await dialog.locator(`[name=${name}]`).fill(String(value));
  await dialog.locator('[type=submit]').click();
  await expect(page.locator('#draft-properties')).toContainText('Radio: 5');
 }finally{
  await browser?.close();
  await app?.close();
 }
});

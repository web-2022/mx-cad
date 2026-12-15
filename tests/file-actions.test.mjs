import {test} from 'node:test';
import {chromium,expect,_electron as electron} from '@playwright/test';
import {makeDm} from '../scripts/block-fixture.mjs';

test('el menú actúa sobre el archivo pulsado aunque otro esté seleccionado',async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox','--enable-unsafe-swiftshader']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.','--enable-unsafe-swiftshader'],env:{...process.env,MX_CAD_TEST:'1'}});
 try{
  const page=browser?await browser.newPage():await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.setViewportSize({width:1450,height:900});
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4180/');
  await page.setInputFiles('#file-input',['a.dm','b.dm'].map(name=>({name,mimeType:'application/octet-stream',buffer:makeDm()})));
  const file=name=>page.locator('#project-tree').getByRole('button',{name:'▣ '+name,exact:true});
  await file('a.dm').click();
  await expect(page.locator('#project-properties button').filter({hasText:/Ajustar al archivo|Ajustar toda la escena|Abrir individualmente|Quitar del proyecto/})).toHaveCount(0);
  const menu=page.locator('#file-actions');
  await file('b.dm').click({button:'right'});
  await expect(menu.locator('button')).toHaveText(['Ajustar al archivo','Quitar del proyecto']);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await file('b.dm').click({button:'right'});
  await menu.getByText('Ajustar al archivo').click();
  await expect(menu).toBeHidden();
  await file('b.dm').click({button:'right'});
  await menu.getByText('Quitar del proyecto').click();
  await expect(file('b.dm')).toHaveCount(0);
  await file('a.dm').dblclick();
  await expect(file('a.dm')).toBeVisible();
 }finally{await (browser??app).close();}
});

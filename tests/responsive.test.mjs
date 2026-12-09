import {test} from 'node:test';
import assert from 'node:assert/strict';
import {_electron as electron, chromium, expect} from '@playwright/test';
test('drawing workspace and controls adapt from phone to ultrawide',{timeout:90000},async()=>{
 const browser=process.env.MX_BLOCK_BROWSER?await chromium.launch({executablePath:process.env.MX_BLOCK_BROWSER,args:['--no-sandbox']}):undefined;
 const app=browser?undefined:await electron.launch({args:['.'],env:{...process.env,MX_CAD_TEST:'1'}});
 try{
  const page=browser?await browser.newPage({hasTouch:true}):await app.firstWindow();
  if(browser)await page.goto(process.env.MX_DWG_URL??'http://127.0.0.1:4173/');
  await page.locator('#project-trigger').waitFor();const widths=[];
  for(const [width,height] of [[320,568],[390,844],[667,375],[768,1024],[1024,768],[1280,720],[1366,768],[1920,1080],[2560,1440],[3440,1440],[3840,2160],[5120,1440]]){
   await page.setViewportSize({width,height});
   const layout=await page.evaluate(()=>{const s=document.querySelector('.shell').getBoundingClientRect(),w=document.querySelector('.workspace').getBoundingClientRect(),top=document.querySelector('.topbar').getBoundingClientRect();return{viewport:innerWidth,left:s.left,right:s.right,workspace:w.width,canvasHeight:document.querySelector('#viewport').getBoundingClientRect().height,topLeft:top.left,topRight:top.right,scroll:document.documentElement.scrollWidth};});
   assert.ok(Math.abs(layout.left)<1&&Math.abs(layout.right-width)<1,JSON.stringify(layout));
   assert.ok(layout.topLeft<=20&&width-layout.topRight<=20,JSON.stringify(layout));
   assert.ok(layout.scroll<=width+1,JSON.stringify(layout));
   if(width<=1050){
    assert.ok(layout.canvasHeight>=150&&layout.workspace>=width*.78,JSON.stringify(layout));
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.locator('#compact-files').click();
    await expect(page.locator('.sidebar')).toBeVisible();
    await page.locator('#collapse-left').click();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.locator('#compact-properties').click();
    await expect(page.locator('.properties')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.properties')).toBeHidden();
   }
   if(width<=780){
    assert.ok(await page.locator('.cad-dock').evaluate((dock,landscape)=>landscape?dock.scrollHeight>dock.clientHeight:dock.scrollWidth>dock.clientWidth,height<500));
    await page.locator('#more-tools').click();
    await expect(page.locator('#terrain-open')).toBeVisible();
    await page.locator('.general summary').click();
    await expect(page.locator('#background-light')).toBeVisible();
    await page.locator('.general summary').click();
    await page.locator('#more-tools').click();
    if(browser){
     await page.locator('#draw-menu summary').tap();
     await expect(page.locator('#draw-point')).toBeVisible();
     await page.locator('#draw-menu summary').tap();
     if(width===390){
      await page.locator('#project-trigger').tap();
      const picker=page.waitForEvent('filechooser');
      await page.locator('#open').tap();
      await (await picker).setFiles('tests/fixtures/layouts.dxf');
      await expect(page.locator('#tab')).toHaveText('layouts.dxf');
      await page.locator('#compact-files').tap();
      await expect(page.locator('#project-tree')).toContainText('layouts.dxf');
      await expect(page.locator('#draw-menu #draw-new-file')).toHaveCount(0);
      await page.locator('#files-panel #draw-new-file').tap();
      await expect(page.locator('#project-tree + #drawing-files')).toContainText('Activo · Dibujo 1.dxf');
      await expect(page.locator('#project-tree')).toContainText('layouts.dxf');
      await page.reload();
     }
    }
   }
   if(width>=1920)widths.push({width,workspace:layout.workspace});
  }
  for(let i=1;i<widths.length;i++)assert.ok(Math.abs((widths[i].workspace-widths[i-1].workspace)-(widths[i].width-widths[i-1].width))<2,JSON.stringify(widths));
  console.log('Responsive workspace widths:',JSON.stringify(widths));
 }finally{await browser?.close();await app?.close();}
});

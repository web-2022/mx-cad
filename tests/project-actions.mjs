export async function projectAction(page, selector) {
 await page.locator('#project-trigger').hover();
 await page.locator(selector).click();
}

export async function downloadProject(page, action, name = 'proyecto') {
 await page.evaluate(() => { Object.defineProperty(window, 'showSaveFilePicker', {configurable:true,value:undefined}); });
 const button=page.locator('#save-project-top');
 const needsName=(await button.textContent())?.endsWith('…');
 await action();
 if(!needsName)return;
 await page.getByLabel('Nombre del archivo', {exact:true}).fill(name);
 await page.locator('#save-project-dialog').getByRole('button', {name:'Descargar',exact:true}).click();
}

export async function createTemporaryProject(page) {
 await projectAction(page, '#clear');
 const discard = page.locator('#new-project-dialog[open] [data-new=discard]');
 const create = page.locator('#create-project-dialog[open] #create-temporary-project');
 await discard.or(create).waitFor();
 if (await discard.isVisible()) await discard.click();
 await create.click();
}

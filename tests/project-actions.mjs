export async function projectAction(page, selector) {
 await page.locator('#project-trigger').hover();
 await page.locator(selector).click();
}

export async function downloadProject(page, action, name = 'proyecto') {
 await page.evaluate(() => { Object.defineProperty(window, 'showSaveFilePicker', {configurable:true,value:undefined}); });
 await action();
 await page.getByLabel('Nombre del archivo', {exact:true}).fill(name);
 await page.locator('#save-project-dialog').getByRole('button', {name:'Descargar',exact:true}).click();
}

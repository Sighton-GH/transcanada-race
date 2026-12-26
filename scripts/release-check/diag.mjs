/* eslint-disable no-undef */
export default async({page,t,say,until,goOn,driving,shot,out})=>{
 const save=async name=>{const [d]=await Promise.all([page.waitForEvent('download'),page.locator('.dialog [data-action=save-log]:visible').first().click()]);await d.saveAs(`${out}/${name}`);say('saved',name);};
 await page.getByRole('button',{name:/^Settings/}).first().click();await page.locator('.tabs [data-tab=graphics]').click();await page.waitForTimeout(300);await page.locator('#record-log').scrollIntoViewIfNeeded();await shot('settings');
 await page.locator('#record-log').check();await page.waitForTimeout(500);await shot('recording-on');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('[data-for=start-mode][data-choose=free-drive]').click();await page.getByRole('button',{name:/Begin the drive/}).click();await driving();
 await page.keyboard.press('KeyO');await until(async()=>{await goOn();return (await t()).speedMps>25;});await page.keyboard.press('KeyV');await page.waitForTimeout(2500);await page.keyboard.press('F8');await page.waitForTimeout(700);await shot('drive-recording');
 if(!(await t()).paused)await page.keyboard.press('Escape');await page.waitForTimeout(500);await shot('pause');await save('one.json');
 // The road download: one section, then the storage it took.
 await page.locator('.dialog [data-action=settings]').click();await page.locator('.tabs [data-tab=graphics]').click();await page.getByRole('button',{name:'Download the road now'}).click();await until(async()=>/^Done|kept/.test(await page.locator('.dialog p[role=status]').last().textContent()),60000);
 say('download',await page.locator('.dialog p[role=status]').last().textContent());await shot('downloaded');
 say('stored',JSON.stringify(await page.evaluate(async()=>{const c=await caches.open('tcr-checked-road-v1'),k=await c.keys();return {files:k.length,use:(await navigator.storage.estimate()).usage};})));
 await page.reload();await page.waitForFunction(()=>window.__tcr,undefined,{timeout:120000});await until(async()=>await page.locator('[data-action=settings]').first().isVisible());await page.waitForTimeout(3000);
 say('badge after reload',await page.locator('aside').filter({hasText:'REC'}).count());
 await page.getByRole('button',{name:/^Settings/}).first().click();await page.locator('.tabs [data-tab=graphics]').click();await page.locator('#record-log').uncheck();await save('two.json');say('badge off',await page.locator('aside').filter({hasText:'REC'}).count());
};

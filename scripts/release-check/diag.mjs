/* eslint-disable no-undef */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export default async({page,t,say,until,goOn,driving,shot,out})=>{
 const save=async name=>{const [d]=await Promise.all([page.waitForEvent('download'),page.locator('.dialog [data-action=save-log]:visible').first().click()]);await d.saveAs(`${out}/${name}`);
  const log=JSON.parse(readFileSync(`${out}/${name}`,'utf8'));assert.equal(log.version,1,'Unexpected diagnostics format');assert.ok(Array.isArray(log.fields)&&log.fields.length&&Array.isArray(log.entries)&&log.entries.length,'Diagnostics file is empty');say('saved',name);return log;};
 await page.getByRole('button',{name:/^Settings/}).first().click();await page.locator('.tabs [data-tab=graphics]').click();await page.waitForTimeout(300);await page.locator('#record-log').scrollIntoViewIfNeeded();await shot('settings');
 await page.locator('#record-log').check();await page.waitForTimeout(500);await shot('recording-on');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('[data-for=start-mode][data-choose=free-drive]').click();await page.getByRole('button',{name:/Begin the drive/}).click();await driving();
 await page.keyboard.press('KeyO');await until(async()=>{await goOn();return (await t()).speedMps>25;});await page.keyboard.press('KeyV');await page.waitForTimeout(2500);await page.keyboard.press('F8');await page.waitForTimeout(700);await shot('drive-recording');
 if(!(await t()).paused)await page.keyboard.press('Escape');await page.waitForTimeout(500);await shot('pause');const first=await save('one.json');
 assert.ok(first.entries.some(entry=>entry.summary&&Array.isArray(entry.rows)&&entry.rows.length),'Diagnostics contain no recorded frames');
 assert.ok(first.entries.some(entry=>entry.event==='mark'&&typeof entry.image==='string'&&entry.image.startsWith('data:image/')),'F8 did not record a marked game picture');
 // The road download: one section, then the storage it took.
 await page.locator('.dialog [data-action=settings]').click();await page.locator('.tabs [data-tab=graphics]').click();await page.getByRole('button',{name:'Download the road now'}).click();await until(async()=>/^Done|kept/.test(await page.locator('.dialog p[role=status]').last().textContent()),60000);
 say('download',await page.locator('.dialog p[role=status]').last().textContent());await shot('downloaded');
 const stored=await page.evaluate(async()=>{const c=await caches.open('tcr-checked-road-v1'),k=await c.keys();return {files:k.length,use:(await navigator.storage.estimate()).usage};});
 assert.ok(stored.files>0,'Road download reported success without cached packages');say('stored',JSON.stringify(stored));
 await page.reload();await page.waitForFunction(()=>window.__tcr,undefined,{timeout:120000});await until(async()=>await page.locator('[data-action=settings]').first().isVisible());await page.waitForTimeout(3000);
 const badge=page.locator('aside').filter({hasText:'REC'});
 assert.equal(await badge.count(),1,'Recording setting did not persist after reload');say('badge after reload',await badge.count());
 await page.getByRole('button',{name:/^Settings/}).first().click();await page.locator('.tabs [data-tab=graphics]').click();await page.locator('#record-log').uncheck();const second=await save('two.json');assert.ok(second.entries.some(entry=>entry.event==='mark'),'Previously marked evidence was lost after reload');assert.equal(await badge.count(),0,'Recording badge remained after recording was turned off');say('badge off',await badge.count());
};

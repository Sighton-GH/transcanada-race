import assert from 'node:assert/strict';
/* global window */
export default async({page,t,say,until,goOn,driving,shot})=>{
 const campaign=()=>page.evaluate(()=>window.__tcr.snapshot().campaign);
 const choose=(field,value)=>page.locator(`[data-for=${field}][data-choose=${value}]`).click();
 for(const look of ['season','christmas']){
 await page.getByRole('button',{name:/Start driving/}).click();await choose('start-mode','free-drive');await choose('start-scenery','season');await choose('start-season','winter');await choose('start-weather','snow');if(look==='christmas')await choose('start-scenery','christmas');
 await page.getByRole('button',{name:/Begin the drive/}).click();await until(async()=>{await goOn();const s=await t();return s.mode==='driving'&&!s.paused;});
 const started=await campaign();assert.equal(started.mode,'free-drive','Winter check must start Freeplay');
 assert.equal(started.season,'winter','Winter selection did not apply');
 assert.equal(started.scenery??'season',look,'Scenery selection did not apply');
 await page.waitForTimeout(800);await shot(look+'-still');
 await until(async()=>{await goOn();if(!(await t()).autopilot)await page.keyboard.press('KeyO');return (await t()).autopilot;});
 await until(async()=>{await goOn();return (await t()).speedMps>70;});await shot(look+'-fast');say(look,((await t()).speedMps*3.6).toFixed(0),await page.locator('#hud-weather').textContent());
 await page.keyboard.press('KeyV');await page.waitForTimeout(1500);await shot(look+'-seat');
 if(!(await t()).paused)await page.keyboard.press('Escape');await page.waitForTimeout(400);
 if(look==='season'){await choose('pause-season','summer');await goOn();await driving();
 await until(async()=>{const c=await campaign();return c.seasonNow==='summer'&&c.season==='winter';});
 await page.waitForTimeout(1500);say('summer picked:',await page.locator('#hud-weather').textContent());await shot('summer-picked');await page.keyboard.press('Escape');await page.waitForTimeout(400);}
 await page.locator('.dialog-pause [data-action=home]').click();await until(async()=>(await t()).mode==='menu');}
};

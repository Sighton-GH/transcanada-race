/* eslint-disable no-undef */
import assert from 'node:assert/strict';
export default async({page,t,say,until,goOn,driving,shot,rest})=>{
 const saves=rest[0];
 const camp=()=>page.evaluate(()=>{const s=window.__tcr.snapshot().campaign;return {mode:s.mode,rivals:s.rivals.length,police:s.police,km:(s.progressM/1000).toFixed(3),progressM:s.progressM,checkpointM:s.checkpointM,elapsedS:s.elapsedS,credits:s.wallet?.credits,season:s.season,seasonNow:s.seasonNow,jumps:s.jumps};});
 const home=async()=>{if((await t()).mode==='driving')await page.keyboard.press('Escape');await page.waitForTimeout(300);await page.locator('.dialog-pause [data-action=home]').click();await until(async()=>(await t()).mode==='menu');};
 for(const mode of ['campaign','free-drive']){
  await page.locator('[data-action=saves]').first().click();await page.locator('#import-save').setInputFiles(`${saves}/${mode}.json`);
  await until(async()=>(await t()).mode==='driving');await until(async()=>{await goOn();return !(await t()).paused;});const opened=await camp();assert.equal(opened.mode,mode,'Imported save changed drive mode');say('old save open',mode,JSON.stringify(opened));await page.waitForTimeout(1500);await shot('opened-'+mode);await home();
 }
 await page.getByRole('button',{name:/Start driving/}).click();await page.waitForTimeout(400);await shot('new-drive-race');
 await page.locator('[data-for=start-mode][data-choose=free-drive]').click();await shot('new-drive-freeplay');await page.locator('[data-for=start-mode][data-choose=campaign]').click();
 await page.getByRole('button',{name:/Begin the drive/}).click();await until(async()=>{await goOn();return (await t()).mode==='driving'&&!(await t()).paused;});await shot('race-grid');const race=await camp();assert.equal(race.mode,'campaign','New race did not start');assert.equal(race.rivals,15,'Race must have 15 rivals');say('race',JSON.stringify(race));
 await page.keyboard.press('KeyO');await page.waitForTimeout(300);const raceAuto=(await t()).autopilot;assert.equal(raceAuto,false,'Autopilot was enabled in a race');say('autopilot in race',raceAuto,await page.locator('#toast').textContent());
 await until(async()=>{await goOn();return (await t()).raceStart.started;});await page.keyboard.down('KeyW');await page.waitForTimeout(6000);await shot('race-under-way');await page.keyboard.up('KeyW');
 if(!(await t()).paused)await page.keyboard.press('Escape');await page.waitForTimeout(500);await shot('race-pause');const raceMap=await page.locator('[data-action=map]').count();assert.equal(raceMap,0,'Map jump was available in a race');say('map in race',raceMap);await home();
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('[data-for=start-mode][data-choose=free-drive]').click();await page.getByRole('button',{name:/Begin the drive/}).click();await driving();const free=await camp();assert.equal(free.mode,'free-drive','New Freeplay did not start');say('freeplay',JSON.stringify(free));
 await page.keyboard.press('KeyO');await until(async()=>{await goOn();return (await t()).speedMps>15;});
 for(const key of ['KeyV','KeyV','KeyO','KeyV','KeyV']){const was=await t();await page.keyboard.press(key);await page.waitForTimeout(1200);const s=await t();say('camera',key,s.cameraMode,'auto',s.autopilot,'paused',s.paused,'clock +',(s.elapsedS-was.elapsedS).toFixed(2));if(key==='KeyV')await shot('camera-'+s.cameraMode);await goOn();}
 await page.keyboard.press('Escape');await page.waitForTimeout(500);await shot('freeplay-pause');await page.locator('[data-for=pause-season][data-choose=winter]').click();await page.locator('[data-action=map]').click();await page.waitForTimeout(1500);await page.getByRole('button',{name:'Revelstoke',exact:true}).click();await page.waitForTimeout(800);await shot('map');
 const destination=Number(await page.locator('#map-go').getAttribute('data-value'));assert.ok(Number.isFinite(destination)&&destination>0,'Map must supply a destination');
 const beforeJump=await camp(),at=Date.now();await page.locator('#map-go').click();await driving();const jumped=await camp();
 assert.equal(jumped.mode,'free-drive','Map jump changed drive mode');assert.equal(jumped.jumps,(beforeJump.jumps??0)+1,'Map jump did not register');
 assert.ok(Math.abs(jumped.checkpointM-destination)<1000,'Map jump did not reach the chosen checkpoint');assert.equal(jumped.seasonNow??jumped.season,'winter','Map jump lost the chosen winter look');
 say('jumped in',Date.now()-at,'ms',JSON.stringify(jumped));await page.waitForTimeout(2000);await shot('after-jump');await goOn();
 await page.keyboard.press('KeyO');await page.waitForTimeout(5000);await goOn();await driving();say('driving on',JSON.stringify(await camp()));
 await page.evaluate(()=>{const end=performance.now()+3200;while(performance.now()<end);});await until(async()=>(await t()).paused,20000);await page.waitForTimeout(500);
 say('freeze says:',await page.locator('.pause-reason').textContent());await shot('froze');await page.locator('.stop-details summary').click();await page.locator('[data-copy-details]').click();await page.waitForTimeout(400);say('button',await page.locator('[data-copy-details]').textContent());await shot('froze-details');
 console.log(await page.evaluate(()=>navigator.clipboard.readText()));
 await goOn();await driving();say('goes on',(await t()).mode);
};

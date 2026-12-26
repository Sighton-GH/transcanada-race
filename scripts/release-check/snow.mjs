export default async({page,t,say,until,goOn,driving,shot})=>{
 for(const look of ['season','christmas']){
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.locator('#start-season').selectOption('winter');await page.locator('#start-weather').selectOption('snow');if(look==='christmas')await page.locator('#start-scenery').selectOption('christmas');
 await page.getByRole('button',{name:/Begin the drive/}).click();await until(async()=>{await goOn();const s=await t();return s.mode==='driving'&&!s.paused;});await page.waitForTimeout(800);await shot(look+'-still');
 await until(async()=>{await goOn();if(!(await t()).autopilot)await page.keyboard.press('KeyO');return (await t()).autopilot;});
 await until(async()=>{await goOn();return (await t()).speedMps>70;});await shot(look+'-fast');say(look,((await t()).speedMps*3.6).toFixed(0),await page.locator('#hud-weather').textContent());
 await page.keyboard.press('KeyV');await page.waitForTimeout(1500);await shot(look+'-seat');
 if(!(await t()).paused)await page.keyboard.press('Escape');await page.waitForTimeout(400);
 if(look==='season'&&await page.locator('[data-for=pause-season]').count()){await page.locator('[data-for=pause-season][data-choose=summer]').click();await goOn();await driving();await page.waitForTimeout(1500);say('summer picked:',await page.locator('#hud-weather').textContent());await shot('summer-picked');await page.keyboard.press('Escape');await page.waitForTimeout(400);}
 await page.locator('.dialog-pause [data-action=home]').click();await until(async()=>(await t()).mode==='menu');}
};

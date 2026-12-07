import {test,expect,type Page} from '@playwright/test';
import type {GameSnapshot} from '../../src/storage';
import type {VehicleState} from '../../src/vehicles';
import type {RenderingProfile} from '../../src/render/profile-rendering';
declare global {interface Window {__tcr:{snapshot:()=>GameSnapshot<VehicleState>;diagnostics:()=>{mode:string;canProfileRendering:boolean;render:{api:string;trees:number;particles:number};clockSteps:number};profileRendering:()=>Promise<RenderingProfile>}}}
async function ready(page:Page,quality='Low'){
 await page.addInitScript(preset=>localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:preset,api:'webgl2',targetFps:30,reducedMotion:true})),quality);
 await page.goto('/?diagnostics');await expect(page.getByRole('button',{name:/Start driving/})).toBeEnabled();
 await expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object')).toBe(true);
}
test.afterEach(async({page},info)=>{
 const result=await page.evaluate(()=>window.__tcr?{diagnostics:window.__tcr.diagnostics(),snapshot:window.__tcr.snapshot()}:null);
 if(result)await info.attach('final-observed-state',{body:JSON.stringify(result,null,2),contentType:'application/json'});
 if(info.status!==info.expectedStatus&&result?.diagnostics.canProfileRendering){
  const before=result.snapshot;
  const profile=await page.evaluate(()=>window.__tcr.profileRendering());
  await info.attach('paused-render-completion-profile',{body:JSON.stringify(profile,null,2),contentType:'application/json'});
  expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(before);
 }
});
test('paused rendering completion diagnostic restores the actual scene and authoritative state',async({page},info)=>{
 await ready(page,'Minimum');const before=await page.evaluate(()=>window.__tcr.snapshot());
 const profile=await page.evaluate(()=>window.__tcr.profileRendering());
 await info.attach('render-completion-profile',{body:JSON.stringify(profile,null,2),contentType:'application/json'});
 expect(profile.restored).toBe(true);expect(profile.variants).toHaveLength(7);
 expect(profile.schemaVersion).toBe(2);expect(profile.variants.every(v=>v.frames.length===3&&v.frames.every(f=>Number.isFinite(f.completedMs)&&f.completedMs>=f.submitMs+f.finishCallMs&&f.fencePolls>=1&&['already-signaled','condition-satisfied'].includes(f.fenceSignal)))).toBe(true);
 expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(before);
 await page.screenshot({path:info.outputPath('06-restored-render.jpg'),type:'jpeg',quality:85});
});
test('production bootstrap, ten cars, quality controls and source attribution',async({page},info)=>{
 const errors:string[]=[],external:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4173')&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url());});
 await ready(page);await page.screenshot({path:info.outputPath('01-menu.jpg'),type:'jpeg',quality:85});
 await page.getByRole('button',{name:/Garage/}).click();await expect(page.locator('.car-card')).toHaveCount(10);
 await page.locator('.car-card').last().click();await expect(page.locator('.car-card[aria-pressed="true"]')).toHaveCount(1);
 await page.screenshot({path:info.outputPath('02-garage.jpg'),type:'jpeg',quality:85});await page.getByRole('button',{name:/Use this car/}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.locator('[data-setting="quality"]').selectOption('Minimum');
 const minimum=await page.evaluate(()=>window.__tcr.diagnostics().render.trees);
 await page.locator('[data-setting="quality"]').selectOption('High');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().render.trees)).toBeGreaterThan(minimum);
 await page.locator('[data-setting="quality"]').selectOption('Low');await page.getByRole('button',{name:/Done/}).click();
 await page.getByRole('button',{name:/Credits/}).click();await expect(page.getByRole('dialog')).toContainText('National Road Network');
 expect(errors).toEqual([]);expect(external).toEqual([]);
 await info.attach('runtime-diagnostics',{body:JSON.stringify(await page.evaluate(()=>window.__tcr.diagnostics()),null,2),contentType:'application/json'});
});
test('drive, pause, recorded replay, photo and browser reload preserve authoritative state',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.snapshot().campaign.paused)).toBe(false);
 const initial=await page.evaluate(()=>window.__tcr.snapshot());
 await page.keyboard.down('KeyW');await page.waitForTimeout(2200);await page.keyboard.up('KeyW');
 await page.keyboard.down('KeyS');await page.waitForTimeout(1600);await page.keyboard.up('KeyS');
 const driven=await page.evaluate(()=>window.__tcr.snapshot());await page.screenshot({path:info.outputPath('03-driving.jpg'),type:'jpeg',quality:85});expect(driven.vehicle.distanceM).toBeGreaterThan(initial.vehicle.distanceM+1);expect(driven.campaign.elapsedS).toBeGreaterThan(initial.campaign.elapsedS+1);
 await page.getByRole('button',{name:/Pause/}).click();const paused=await page.evaluate(()=>window.__tcr.snapshot());
 await page.waitForTimeout(500);expect((await page.evaluate(()=>window.__tcr.snapshot())).campaign.elapsedS).toBe(paused.campaign.elapsedS);
 await page.getByRole('button',{name:'Photo mode',exact:true}).click();await page.screenshot({path:info.outputPath('04-photo.jpg'),type:'jpeg',quality:85});
 await page.getByRole('button',{name:'Return to drive',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'Replay your drive',exact:true}).click();const beforeReplay=await page.evaluate(()=>window.__tcr.snapshot());
 await page.locator('#replay-cursor').press('Home');await page.locator('#replay-cursor').press('ArrowRight');
 await page.screenshot({path:info.outputPath('05-replay.jpg'),type:'jpeg',quality:85});
 const afterReplay=await page.evaluate(()=>window.__tcr.snapshot());expect(afterReplay).toEqual(beforeReplay);
 await page.getByRole('button',{name:/Return to paused drive/}).click();
 const save=page.getByRole('button',{name:'Save drive',exact:true});await expect(save).toBeEnabled();await save.click();
 await expect(page.getByRole('status')).toContainText(/saved/i);
 const saved=await page.evaluate(()=>window.__tcr.snapshot());await page.reload();await expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object')).toBe(true);
 await page.getByRole('button',{name:/Continue journey/}).click();await page.getByRole('button',{name:/Pause/}).click();
 const loaded=await page.evaluate(()=>window.__tcr.snapshot());expect(loaded.campaign.runId).toBe(saved.campaign.runId);expect(loaded.vehicle.distanceM).toBeGreaterThanOrEqual(saved.vehicle.distanceM);expect(loaded.vehicle.distanceM-saved.vehicle.distanceM).toBeLessThan(2);
 expect(errors).toEqual([]);
});

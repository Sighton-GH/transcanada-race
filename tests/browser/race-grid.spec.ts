import {test,expect} from '@playwright/test';
import type {GameSnapshot} from '../../src/storage';
import type {VehicleState} from '../../src/vehicles';
import {ready,driveAlongProductionRoad,attachStartupOnFailure} from './drive-fixture';
const rivalIds=(snapshot:GameSnapshot<VehicleState>)=>snapshot.campaign.rivals.map(rival=>rival.id);
const rivalPauseState=(snapshot:GameSnapshot<VehicleState>)=>snapshot.campaign.rivals.map(rival=>({id:rival.id,status:rival.status,progressM:rival.progressM}));
test.afterEach(async({page},info)=>{
 await attachStartupOnFailure(page,info);
 const result=await page.evaluate(()=>window.__tcr?{diagnostics:window.__tcr.diagnostics(),snapshot:window.__tcr.snapshot()}:null);
 if(result)await info.attach('final-race-grid-state',{body:JSON.stringify(result,null,2),contentType:'application/json'});
});
test('D03/G09 production race grid persists through driving, pause, save and reload',async({page,browserName},info)=>{
 test.skip(browserName!=='chromium','This production integration scenario is Chromium-only.');
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const hope=process.env.TCR_CYPRESS_FIXTURE==='hope-drive';
 await ready(page,'Minimum');
 if(hope)await expect(page.locator('#coverage-label')).toContainText('171.275 km to Hope');
 await page.getByRole('button',{name:/Start driving/}).click();
 await expect(page.locator('#start-mode')).toBeVisible();
 await page.locator('#start-mode').selectOption('campaign');
 await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const opening=await page.evaluate(()=>{
  const snapshot=window.__tcr.snapshot(),diagnostics=window.__tcr.diagnostics(),hudPlace=document.querySelector('#hud-place');
  return {snapshot,diagnostics,hudPlaceText:hudPlace?.textContent??''};
 }),initial=opening.snapshot,initialRivalIds=rivalIds(initial);
 expect(initial.campaign.mode).toBe('campaign');
 const diagnosticRivals=opening.diagnostics.rivals;
 expect(diagnosticRivals).toBe(15);
 expect(initialRivalIds).toHaveLength(15);
 expect(new Set(initialRivalIds).size).toBe(15);
 expect(new Set(['player',...initialRivalIds]).size).toBe(16);
 await expect(page.locator('#hud-place')).toBeVisible();
 await expect(page.locator('#hud-place span')).toHaveText('/16');
 const standingsText=opening.hudPlaceText;
 expect(standingsText).toMatch(/^([1-9]|1[0-6])\/16$/);
 const grid={queued:initial.campaign.rivals.filter(r=>r.status==='queued').length,place:opening.hudPlaceText};
 expect(grid).toEqual({queued:15,place:'1/16'});
 const keyboardTrace=await driveAlongProductionRoad(page);
 await info.attach('actual-race-keyboard-driving-trace',{body:JSON.stringify(keyboardTrace,null,2),contentType:'application/json'});
 const driven=await page.evaluate(()=>window.__tcr.snapshot());
 await page.screenshot({path:info.outputPath('race-grid-driving.jpg'),type:'jpeg',quality:85});
 expect(rivalIds(driven)).toEqual(initialRivalIds);
 expect(driven.campaign.status).toBe('racing');
 expect(driven.vehicle.distanceM).toBeGreaterThan(initial.vehicle.distanceM+1);
 expect(driven.campaign.elapsedS).toBeGreaterThan(initial.campaign.elapsedS+1);
 expect(driven.campaign.validatedProgressM).toBeGreaterThan(initial.campaign.validatedProgressM+1);
 expect(Math.abs(driven.vehicle.speedMps)).toBeLessThan(.5);
 expect(Math.abs(driven.vehicle.lateralSpeedMps)).toBeLessThan(.5);
 const movingRivals=driven.campaign.rivals.filter(rival=>rival.progressM>0||rival.vehicle.distanceM>0).map(rival=>rival.id);
 expect(movingRivals.length).toBeGreaterThan(0);
 await page.getByRole('button',{name:/Pause/}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(true);
 const paused=await page.evaluate(()=>window.__tcr.snapshot());
 expect(rivalIds(paused)).toEqual(initialRivalIds);
 await page.waitForTimeout(500);
 const pausedLater=await page.evaluate(()=>window.__tcr.snapshot());
 expect(pausedLater.campaign.elapsedS).toBe(paused.campaign.elapsedS);
 expect(rivalPauseState(pausedLater)).toEqual(rivalPauseState(paused));
 await page.getByRole('button',{name:/Continue driving/}).click();
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const resumed=await page.evaluate(()=>window.__tcr.snapshot());
 expect(rivalIds(resumed)).toEqual(initialRivalIds);
 await page.getByRole('button',{name:/Pause/}).click();
 const save=page.getByRole('button',{name:'Save drive',exact:true});
 await expect(save).toBeEnabled();
 await save.click();
 await expect(page.getByRole('status')).toContainText(/saved/i);
 const saved=await page.evaluate(()=>window.__tcr.snapshot()),savedRivalIds=rivalIds(saved);
 expect(savedRivalIds).toEqual(initialRivalIds);
 await page.reload();
 await expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object')).toBe(true);
 const continueJourney=page.getByRole('button',{name:/Continue journey/});
 await expect(continueJourney).toBeEnabled();
 await continueJourney.click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const loaded=await page.evaluate(()=>window.__tcr.snapshot()),loadedRivalIds=rivalIds(loaded);
 await page.screenshot({path:info.outputPath('race-grid-reloaded.jpg'),type:'jpeg',quality:85});
 expect(loaded.campaign.mode).toBe('campaign');
 expect(loaded.campaign.runId).toBe(saved.campaign.runId);
 expect(loadedRivalIds).toEqual(savedRivalIds);
 // Fixed cast IDs alone cannot distinguish restored opponents from a new field.
 for(const [i,rival] of loaded.campaign.rivals.entries()){
  const previous=saved.campaign.rivals[i]!;
  expect(rival.history.slice(0,previous.history.length)).toEqual(previous.history);
  expect(rival.vehicle.distanceM).toBeGreaterThanOrEqual(previous.vehicle.distanceM);
  expect(rival.checkpointM).toBe(previous.checkpointM);
 }
 expect(saved.campaign.rivals.some(r=>r.history.length>0&&r.vehicle.distanceM>0)).toBe(true);
 expect(new Set(['player',...loadedRivalIds]).size).toBe(16);
 expect(loaded.campaign.elapsedS).toBeGreaterThanOrEqual(saved.campaign.elapsedS);
 expect(loaded.vehicle.distanceM).toBeGreaterThanOrEqual(saved.vehicle.distanceM);
 expect(loaded.vehicle.distanceM-saved.vehicle.distanceM).toBeLessThan(2);
 await info.attach('race-grid-persistence-evidence',{body:JSON.stringify({
  standingsText,
  initial:{runId:initial.campaign.runId,rivalIds:initialRivalIds},
  driving:{playerDistanceDeltaM:driven.vehicle.distanceM-initial.vehicle.distanceM,validatedProgressDeltaM:driven.campaign.validatedProgressM-initial.campaign.validatedProgressM,elapsedDeltaS:driven.campaign.elapsedS-initial.campaign.elapsedS,movingRivals},
  pause:{rivalIds:rivalIds(paused),elapsedS:paused.campaign.elapsedS,elapsedAfterWaitS:pausedLater.campaign.elapsedS,rosterState:rivalPauseState(pausedLater)},
  reload:{runId:loaded.campaign.runId,savedRivalIds,loadedRivalIds,vehicleDistanceDeltaM:loaded.vehicle.distanceM-saved.vehicle.distanceM},
 },null,2),contentType:'application/json'});
 expect(errors).toEqual([]);
});

test('G01/G08/G12 Hope launches at the root and R returns the car to a lane',async({page})=>{
 test.skip(process.env.TCR_CYPRESS_FIXTURE!=='hope-drive','Hope build only');
 await page.addInitScript(()=>localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:'Minimum',api:'webgl2',targetFps:30})));
 await page.goto('/');
 await page.getByRole('button',{name:/Start driving/}).click();
 await expect(page.locator('#coverage-label')).toContainText('171.275 km to Hope');
 await page.locator('#start-mode').selectOption('free-drive');
 await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect(page.getByRole('dialog')).toBeHidden();
 await page.keyboard.press('KeyR');
 await expect(page.getByRole('status')).toContainText('Back on the road.');
 await expect(page.getByRole('dialog')).toBeHidden();
});

import {test,expect,type Page} from '@playwright/test';
import type {GameSnapshot} from '../../src/storage';
import type {VehicleState} from '../../src/vehicles';
import type {TransCanadaGame} from '../../src/app/game';
import {ready,driveAlongProductionRoad,attachStartupOnFailure,started} from './drive-fixture';
type Diagnostics=ReturnType<TransCanadaGame['diagnostics']>;
type Point={x:number;z:number};
const apart=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
/** Records each countdown cue the HUD shows ('' when hidden) from now on. */
async function recordCountdown(page:Page){await page.evaluate(()=>{const el=document.querySelector<HTMLElement>('#race-countdown')!,seen:string[]=[];const note=()=>{const cue=el.hidden?'':el.dataset.cue??'';if(seen.at(-1)!==cue)seen.push(cue);};note();new MutationObserver(note).observe(el,{attributes:true,attributeFilter:['data-cue','hidden']});(window as unknown as {__countdownCues:string[]}).__countdownCues=seen;});}
const countdownCues=(page:Page)=>page.evaluate(()=>(window as unknown as {__countdownCues:string[]}).__countdownCues);
/**
 * Screenshot while driving. Capturing a large software-rendered frame can hold back the next
 * animation frame past the game's 250 ms presentation guard, which pauses the drive as any long
 * hitch does. That guard is not under test here: record it and drive on.
 */
async function screenshotDriving(page:Page,path:string){
 await page.screenshot({path,type:'jpeg',quality:85});
 const state=await page.evaluate(()=>({mode:window.__tcr.diagnostics().mode,lastStall:(window.__tcr.diagnostics() as unknown as Diagnostics).lastStall}));
 if(state.mode!=='paused')return null;
 expect(state.lastStall?.source).toMatch(/presentation-age|raf-interval/);
 await page.getByRole('button',{name:/Continue driving/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 return state.lastStall;
}
async function beginRace(page:Page){
 await page.getByRole('button',{name:/Start driving/}).click();
 await expect(page.locator('#start-mode')).toBeVisible();
 await page.locator('#start-mode').selectOption('campaign');
 await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
}
const rivalIds=(snapshot:GameSnapshot<VehicleState>)=>snapshot.campaign.rivals.map(rival=>rival.id);
const rivalPauseState=(snapshot:GameSnapshot<VehicleState>)=>snapshot.campaign.rivals.map(rival=>({id:rival.id,status:rival.status,progressM:rival.progressM}));
test.afterEach(async({page},info)=>{
 await attachStartupOnFailure(page,info);
 const result=await page.evaluate(()=>window.__tcr?{diagnostics:window.__tcr.diagnostics(),snapshot:window.__tcr.snapshot()}:null);
 if(result)await info.attach('final-race-grid-state',{body:JSON.stringify(result,null,2),contentType:'application/json'});
});
test('D03/G09/G17 production race lines up the whole field, counts down, and persists through driving, pause, save and reload',async({page,browserName},info)=>{
 test.skip(browserName!=='chromium','This production integration scenario is Chromium-only.');
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const hope=process.env.TCR_CYPRESS_FIXTURE==='hope-drive';
 await ready(page,'Minimum');
 if(hope)await expect(page.locator('#coverage-label')).toContainText('171.275 km to Hope');
 await beginRace(page);
 await recordCountdown(page);
 const opening=await page.evaluate(()=>{
  const snapshot=window.__tcr.snapshot(),diagnostics=window.__tcr.diagnostics() as unknown as Diagnostics,hudPlace=document.querySelector('#hud-place'),banner=document.querySelector<HTMLElement>('#race-countdown')!;
  return {snapshot,diagnostics,telemetry:window.__tcr.driveTelemetry(),hudPlaceText:hudPlace?.textContent??'',banner:{hidden:banner.hidden,cue:banner.dataset.cue??''}};
 }),initial=opening.snapshot,initialRivalIds=rivalIds(initial);
 const screenshotStall=await screenshotDriving(page,info.outputPath('race-grid-countdown.jpg'));
 if(screenshotStall)await recordCountdown(page); // The interrupted count starts again from 3.
 expect(initial.campaign.mode).toBe('campaign');
 const diagnosticRivals=opening.diagnostics.rivals;
 expect(diagnosticRivals).toBe(15);
 expect(initialRivalIds).toHaveLength(15);
 expect(new Set(initialRivalIds).size).toBe(15);
 expect(new Set(['player',...initialRivalIds]).size).toBe(16);
 // The countdown is on screen and the race clock has not started.
 expect(opening.telemetry.raceStart.started).toBe(false);
 expect(opening.banner.hidden).toBe(false);
 expect(['ready','3','2','1']).toContain(opening.banner.cue);
 expect(initial.campaign.elapsedS).toBe(0);
 // Every rival is a real car on its grid slot from the first frame: none waits in a queue to appear later.
 expect(initial.campaign.rivals.every(rival=>rival.status==='racing')).toBe(true);
 expect([...opening.diagnostics.physicalRivals].sort()).toEqual([...initialRivalIds].sort());
 expect(initial.campaign.rivals.every(rival=>rival.progressM>initial.campaign.validatedProgressM)).toBe(true);
 const cars=[initial.vehicle.position,...initial.campaign.rivals.map(rival=>rival.vehicle.position)];
 for(const [i,a] of cars.entries())for(const b of cars.slice(i+1))expect(apart(a,b)).toBeGreaterThan(4.5);
 await expect(page.locator('#hud-place')).toBeVisible();
 await expect(page.locator('#hud-place span')).toHaveText('/16');
 const standingsText=opening.hudPlaceText;
 expect(standingsText).toBe('16/16'); // The player starts at the back of the grid.
 // Floor it during the countdown: nobody moves and the race clock waits until GO.
 const held:{started:boolean;speedMps:number;elapsedS:number;playerMovedM:number;rivalMovedM:number}[]=[];
 await page.keyboard.down('KeyW');
 try{
  for(const until=Date.now()+30_000;Date.now()<until;){
   const sample=await page.evaluate(()=>({telemetry:window.__tcr.driveTelemetry(),rivals:window.__tcr.snapshot().campaign.rivals.map(rival=>rival.vehicle.position)}));
   const t=sample.telemetry;
   held.push({started:t.raceStart.started,speedMps:t.speedMps,elapsedS:t.elapsedS,playerMovedM:apart(t,initial.vehicle.position),
    rivalMovedM:Math.max(...sample.rivals.map((position,i)=>apart(position,initial.campaign.rivals[i]!.vehicle.position)))});
   if(t.raceStart.started)break;
   await page.waitForTimeout(100);
  }
  expect(held.at(-1)!.started).toBe(true);
  const beforeGo=held.filter(sample=>!sample.started);
  expect(beforeGo.length).toBeGreaterThanOrEqual(3);
  for(const sample of beforeGo){
   expect(sample.elapsedS).toBe(0);expect(Math.abs(sample.speedMps)).toBeLessThan(.2);
   expect(sample.playerMovedM).toBeLessThan(.1);expect(sample.rivalMovedM).toBeLessThan(.1);
  }
  // From GO the same pedal drives the car.
  await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().speedMps),{timeout:10_000}).toBeGreaterThan(1);
 }finally{await page.keyboard.up('KeyW');}
 // The whole field pulls away; let it clear the road ahead before driving on.
 await expect.poll(()=>page.evaluate(()=>{const s=window.__tcr.snapshot();return Math.min(...s.campaign.rivals.map(rival=>rival.progressM))-s.campaign.validatedProgressM;}),{timeout:30_000}).toBeGreaterThan(30);
 const cues=await countdownCues(page);
 expect(cues.filter(cue=>cue!=='ready')).toEqual(['3','2','1','GO','']);
 await expect(page.locator('#race-countdown')).toBeHidden();
 await expect(page.locator('#autopilot-button')).toBeHidden();
 await page.keyboard.press('KeyO');
 await expect(page.locator('#toast')).toContainText('The autopilot is for Freeplay');
 expect((await page.evaluate(()=>window.__tcr.driveTelemetry())).autopilot).toBe(false);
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
 const movingRivals=driven.campaign.rivals.filter((rival,i)=>rival.progressM>initial.campaign.rivals[i]!.progressM+5).map(rival=>rival.id);
 expect(movingRivals).toEqual(initialRivalIds);
 // No rival was created later: a rival that left the coordinator becomes a body again only out of view (beyond 700 m).
 const actors=(await page.evaluate(()=>window.__tcr.diagnostics() as unknown as Diagnostics)).actors!;
 for(const event of actors.events.filter(event=>event.kind==='promoted'&&initialRivalIds.includes(event.id)))expect(event.elapsedS===0||(event.separationM??0)>700,JSON.stringify(event)).toBe(true);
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
 await started(page);
 const continueJourney=page.getByRole('button',{name:/Continue journey/});
 await expect(continueJourney).toBeEnabled();
 await continueJourney.click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const loaded=await page.evaluate(()=>window.__tcr.snapshot()),loadedRivalIds=rivalIds(loaded);
 await page.screenshot({path:info.outputPath('race-grid-reloaded.jpg'),type:'jpeg',quality:85});
 // A save made after GO resumes at once: no second countdown mid-route.
 expect((await page.evaluate(()=>window.__tcr.driveTelemetry())).raceStart).toEqual({started:true,cue:null,remainingS:0});
 await expect(page.locator('#race-countdown')).toBeHidden();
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
  countdown:{cues,held,physicalRivalsAtOpening:opening.diagnostics.physicalRivals.length,actors,screenshotStall},
 pause:{rivalIds:rivalIds(paused),elapsedS:paused.campaign.elapsedS,elapsedAfterWaitS:pausedLater.campaign.elapsedS,rosterState:rivalPauseState(pausedLater)},
  reload:{runId:loaded.campaign.runId,savedRivalIds,loadedRivalIds,vehicleDistanceDeltaM:loaded.vehicle.distanceM-saved.vehicle.distanceM},
 },null,2),contentType:'application/json'});
 expect(errors).toEqual([]);
});

test('D03/G12/G17 a grid save restores to the whole grid, and a pause on the grid starts the count again',async({page,browserName},info)=>{
 test.skip(browserName!=='chromium','This production integration scenario is Chromium-only.');
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await ready(page,'Minimum');
 await beginRace(page);
 await page.getByRole('button',{name:/Pause/}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(true);
 await expect(page.locator('[data-action=map], [data-action=resume-autopilot], #pause-police')).toHaveCount(0);
 await expect(page.locator('[data-for=pause-season]')).toHaveCount(4);
 const paused=await page.evaluate(()=>window.__tcr.driveTelemetry().raceStart);
 expect(paused.started).toBe(false);
 await expect(page.locator('#race-countdown')).toBeHidden(); // Nothing counts behind the pause menu.
 await page.waitForTimeout(1000);
 expect(await page.evaluate(()=>window.__tcr.driveTelemetry().raceStart)).toEqual(paused);
 const save=page.getByRole('button',{name:'Save drive',exact:true});
 await expect(save).toBeEnabled();await save.click();
 await expect(page.getByRole('status')).toContainText(/saved/i);
 const saved=await page.evaluate(()=>window.__tcr.snapshot());
 expect(saved.campaign.start).toBeDefined();expect(saved.campaign.elapsedS).toBe(0);
 await page.reload();
 await started(page);
 const continueJourney=page.getByRole('button',{name:/Continue journey/});
 await expect(continueJourney).toBeEnabled();await continueJourney.click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 await recordCountdown(page);
 const restored=await page.evaluate(()=>({snapshot:window.__tcr.snapshot(),diagnostics:window.__tcr.diagnostics() as unknown as Diagnostics,raceStart:window.__tcr.driveTelemetry().raceStart}));
 // The grid save restores the whole grid, every rival a real car on its slot, and the whole countdown.
 expect(restored.snapshot.campaign.runId).toBe(saved.campaign.runId);
 expect(restored.raceStart.started).toBe(false);expect(restored.raceStart.remainingS).toBeGreaterThan(3);
 expect([...restored.diagnostics.physicalRivals].sort()).toEqual(saved.campaign.rivals.map(rival=>rival.id).sort());
 for(const [i,rival] of restored.snapshot.campaign.rivals.entries())expect(apart(rival.vehicle.position,saved.campaign.rivals[i]!.vehicle.position)).toBeLessThan(.1);
 // Pause late in the count: back on the road it starts again from 3, so GO never comes a moment after returning.
 let late=restored.raceStart;
 for(const until=Date.now()+20_000;late.remainingS>=1.9&&!late.started&&Date.now()<until;){await page.waitForTimeout(40);late=await page.evaluate(()=>window.__tcr.driveTelemetry().raceStart);}
 await page.getByRole('button',{name:/Pause/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(true);
 const pausedLate=await page.evaluate(()=>window.__tcr.driveTelemetry().raceStart);
 expect(pausedLate.started,'The pause must land before GO').toBe(false);
 expect(['2','1']).toContain(pausedLate.cue);
 await page.getByRole('button',{name:/Continue driving/}).click();
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().raceStart.started),{timeout:30_000}).toBe(true);
 // The race starts in a physics step; the banner says so on the next drawn frame, which a software renderer can hold back.
 await expect.poll(async()=>(await countdownCues(page)).includes('GO')).toBe(true);
 const cues=await countdownCues(page),afterPause=cues.slice(cues.indexOf('')+1);
 expect(cues.slice(0,cues.indexOf(''))).toContain('ready');
 expect(afterPause.filter(cue=>cue!=='')).toEqual(['3','2','1','GO']);
 await info.attach('race-grid-restore-evidence',{body:JSON.stringify({paused,restored:restored.raceStart,pausedLate,cues,physicalRivals:restored.diagnostics.physicalRivals.length},null,2),contentType:'application/json'});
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

import {expect,test} from '@playwright/test';
import type {Page,TestInfo} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import type {NationalManifest} from '../../src/world/national-data';
import { driveAlongProductionRoad, ready, started } from './drive-fixture';

async function profilePilotReload(page:Page,info:TestInfo){
 if(process.env.TCR_PILOT_PROFILE!=='1')return async()=>{};
 const session=await page.context().newCDPSession(page);
 await session.send('Profiler.enable');
 await session.send('Profiler.start');
 return async()=>{
  try{
   const {profile}=await session.send('Profiler.stop');
   await info.attach('pilot-reload.cpuprofile',{body:JSON.stringify(profile),contentType:'application/json'});
  }finally{await session.detach();}
 };
}

async function attachPilotStartup(page:Page,info:TestInfo,name:string){
 const observed=await page.evaluate(()=>{
  const marks=performance.getEntriesByType('mark').filter(mark=>mark.name.startsWith('tcr-pilot-startup:'))
   .map(({name,startTime})=>({name:name.slice('tcr-pilot-startup:'.length),atMs:startTime}));
  const sceneChecks=performance.getEntriesByName('tcr-scene-readiness:effects','mark')
   .map(mark=>({atMs:mark.startTime,detail:(mark as PerformanceMark).detail}));
  const resources=(performance.getEntriesByType('resource') as PerformanceResourceTiming[])
   .filter(entry=>new URL(entry.name).pathname.startsWith('/world/stream-pilot/'))
   .map(entry=>({path:new URL(entry.name).pathname,startMs:entry.startTime,responseEndMs:entry.responseEnd,bytes:entry.encodedBodySize}));
  return {marks,sceneChecks,resources};
 });
 if(observed.marks.length)await info.attach(name,{body:JSON.stringify(observed),contentType:'application/json'});
 return observed.marks;
}

test.afterEach(async({page},info)=>{
 if(info.status===info.expectedStatus)return;
 await attachPilotStartup(page,info,'pilot-startup-at-failure');
 const observed=await page.evaluate(()=>window.__tcr?{
  diagnostics:window.__tcr.diagnostics(),vehicle:window.__tcr.driveTelemetry(),
 }:null);
 if(observed)await info.attach('pilot-last-observed-state',{body:JSON.stringify(observed),contentType:'application/json'});
});

test('G03/G22 loads two source tiles and drives through their seam and origin shift',async({page,browserName},info)=>{
 test.skip(browserName!=='chromium'||process.env.VITE_TCR_ENABLE_WORLD_PILOT!=='1','Opt-in local pilot build.');
 const requests:string[]=[],errors:string[]=[];
 page.on('request',request=>{
  const path=new URL(request.url()).pathname;
  if(path.startsWith('/world/stream-pilot/'))requests.push(path);
 });
 page.on('pageerror',error=>errors.push(error.message));
 const getPilot=()=>page.evaluate(()=>(window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>).streamingPilot);
 const readyToDrive=()=>expect.poll(()=>page.evaluate(()=>(window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>).readyToDrive)).toBe(true);
 const snapshot=()=>page.evaluate(()=>window.__tcr.snapshot());
 await ready(page,'Minimum','/?diagnostics&stream-pilot');
 const startup=await attachPilotStartup(page,info,'pilot-startup');
 const phases=startup.map(mark=>mark.name);
 expect(phases[0]).toBe('begin');
 expect(phases.at(-1)).toBe('ready');
 expect(phases.indexOf('coverage:begin')).toBeGreaterThan(0);
 expect(phases.indexOf('coverage:end')).toBeGreaterThan(phases.indexOf('coverage:begin'));
 expect(phases.indexOf('warmup:begin')).toBeGreaterThan(phases.indexOf('coverage:end'));
 expect(phases.indexOf('warmup:fence-ready')).toBeGreaterThan(phases.indexOf('warmup:begin'));
 expect(phases.indexOf('warmup:fence-ready')).toBeLessThan(phases.indexOf('warmup:end'));
 const start=await getPilot();
 expect(start).not.toBeNull();
 expect(start!.ids).toEqual(['horseshoe-pilot-00','horseshoe-pilot-01']);
 expect(start!.currentTileId).toBe(start!.ids[0]);
 expect(start!.seamM).toBeGreaterThan(0);
 expect(start!.originShifts).toBe(0);
 expect(start!.meshOrigins).toHaveLength(2);
 expect(Math.abs(start!.meshOrigins[1]!.lon-start!.meshOrigins[0]!.lon)).toBeGreaterThan(.01);
 const tileRequests=requests.filter(p=>p.endsWith('.bin'));
 expect(tileRequests).toHaveLength(2);
 expect(new Set(tileRequests).size).toBe(2);
 await page.getByRole('button',{name:/Start driving/}).click();
 await page.locator('#start-mode').selectOption('campaign');
 await page.getByRole('button',{name:/Begin the drive/}).click();
 await readyToDrive();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const initial=await snapshot();
 const trace=await driveAlongProductionRoad(page,{brakeAfterM:start!.seamM+20});
 const driven=await snapshot(), crossed=await getPilot(), telemetry=await page.evaluate(()=>window.__tcr.driveTelemetry());
 await info.attach('world-streaming-pilot', {body:JSON.stringify({requests,start,crossed,trace,telemetry,
  before:{position:initial.globalPosition,runId:initial.campaign.runId,clock:initial.campaign.elapsedS},
  after:{position:driven.globalPosition,runId:driven.campaign.runId,clock:driven.campaign.elapsedS},
 }),contentType:'application/json'});
 expect(crossed!.currentTileId).toBe(start!.ids[1]);
 expect(crossed!.ids).toEqual(start!.ids);
 expect(crossed!.meshOrigins).toEqual(start!.meshOrigins);
 expect(crossed!.originShifts).toBe(1);
 expect(crossed!.collisionOrigin).not.toEqual(start!.collisionOrigin);
 expect(initial.campaign.rivals).toHaveLength(15);
 expect(driven.campaign.runId).toBe(initial.campaign.runId);
 expect(driven.campaign.rivals.map(r=>r.id)).toEqual(initial.campaign.rivals.map(r=>r.id));
 expect(driven.campaign.validatedProgressM).toBeGreaterThan(start!.seamM+12);
 expect(driven.campaign.elapsedS).toBeGreaterThan(initial.campaign.elapsedS+3);
 expect(driven.vehicle.distanceM).toBeGreaterThan(start!.seamM+12);
 expect(telemetry.groundedWheels).toBeGreaterThanOrEqual(3);
 expect(Math.abs(driven.vehicle.speedMps)).toBeLessThan(.5);
 expect(telemetry.paused).toBe(false);
 await page.screenshot({path:info.outputPath('pilot-after-seam.jpg'),type:'jpeg',quality:85});
 await page.getByRole('button',{name:/Pause/}).click();
 await page.getByRole('button',{name:'Save drive',exact:true}).click();
 await expect(page.getByRole('status')).toContainText(/saved/i);
 const saved=await snapshot();
 await info.attach('pilot-save-summary',{body:JSON.stringify({
  progressM:saved.campaign.validatedProgressM,
  racers:saved.campaign.rivals.map(({id,carId,status,progressM,history})=>({id,carId,status,progressM,history})),
 }),contentType:'application/json'});
 await page.reload();await started(page);
 const continueJourney=page.getByRole('button',{name:/Continue journey/});
 await expect(continueJourney).toBeEnabled();
 const stopProfile=await profilePilotReload(page,info);
 try{
  await continueJourney.click();
  await readyToDrive();
  await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
  const loaded=await snapshot();
  expect(loaded.campaign.runId).toBe(saved.campaign.runId);
  expect(loaded.campaign.rivals.map(r=>r.id)).toEqual(saved.campaign.rivals.map(r=>r.id));
  expect(saved.campaign.rivals.some(r=>r.history.length>0&&r.vehicle.distanceM>0)).toBe(true);
  for(const [i,rival] of loaded.campaign.rivals.entries()){
   const prior=saved.campaign.rivals[i]!;
   expect(rival.history.slice(0,prior.history.length)).toEqual(prior.history);
   expect(rival.vehicle.distanceM).toBeGreaterThanOrEqual(prior.vehicle.distanceM);
   expect(rival.checkpointM).toBe(prior.checkpointM);
  }
  expect(loaded.campaign.checkpointM).toBe(saved.campaign.checkpointM);
  expect(loaded.campaign.nextCheckpointM).toBe(saved.campaign.nextCheckpointM);
  expect(loaded.campaign.validatedProgressM).toBeGreaterThanOrEqual(saved.campaign.validatedProgressM);
  expect(Math.abs(loaded.vehicle.distanceM-saved.vehicle.distanceM)).toBeLessThan(2);
  const savedPose=saved.vehicle.position,loadedPose=loaded.vehicle.position;
  expect(Math.hypot(loadedPose.x-savedPose.x,loadedPose.y-savedPose.y,loadedPose.z-savedPose.z)).toBeLessThan(2);
  expect((await getPilot())!.currentTileId).toBe(start!.ids[1]);
  expect((await getPilot())!.meshOrigins).toEqual(start!.meshOrigins);
  await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().elapsedS)).toBeGreaterThan(saved.campaign.elapsedS+.5);
  const resumed=await page.evaluate(()=>({diagnostics:window.__tcr.diagnostics(),vehicle:window.__tcr.driveTelemetry()}));
  expect(resumed.vehicle.paused).toBe(false);
  expect(resumed.vehicle.groundedWheels).toBeGreaterThanOrEqual(3);
  expect((resumed.diagnostics as ReturnType<TransCanadaGame['diagnostics']>).stalls).toBe(0);
  await attachPilotStartup(page,info,'pilot-startup-after-reload');
  await info.attach('pilot-resumed-state',{body:JSON.stringify(resumed),contentType:'application/json'});
  expect(errors).toEqual([]);
 }finally{
  await stopProfile();
 }
});

test('G01/G03/G22 missing adjacent source tile prevents the browser from offering a drive',async({page,browserName},info)=>{
 const mode=process.env.VITE_TCR_ENABLE_WORLD_PILOT;
 test.skip(browserName!=='chromium'||(mode!=='1'&&mode!=='opening'),'Opt-in local pilot build.');
 const manifest=JSON.parse(readFileSync(join(process.env.TCR_BROWSER_DIST??'dist','world/stream-pilot/manifest.json'),'utf8')) as NationalManifest;
 expect(manifest.tiles).toHaveLength(2);
 expect(manifest.tiles[1]!.startChainage).toBeCloseTo(manifest.tiles[0]!.endChainage,4);
 const missingTile=manifest.tiles[1]!;
 const injected:string[]=[];
 await page.route(`**/${missingTile.path}`,async route=>{
  const path=new URL(route.request().url()).pathname;
  if(!injected.length){injected.push(path);await route.fulfill({status:404,body:'test-only missing pilot tile'});}
  else await route.continue();
 });
 await page.goto(mode==='opening'?'/?diagnostics':'/?diagnostics&stream-pilot');
 const error=page.getByRole('dialog');
 await expect(error).toContainText('The road is temporarily unavailable.');
 await expect(error).toContainText(`National package unavailable (404): ${missingTile.id}`);
 await expect(error.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
 expect(injected).toEqual(['/'+missingTile.path]);
 expect(await page.evaluate(()=>({ready:typeof window.__tcr==='object',warmup:performance.getEntriesByName('tcr-pilot-startup:warmup:begin').length}))).toEqual({ready:false,warmup:0});
 await attachPilotStartup(page,info,'pilot-startup-with-missing-tile');
});

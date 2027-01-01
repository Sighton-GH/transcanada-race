import {expect,type Page,type TestInfo} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {WorldRoute,type WorldManifest,type RoutePackage} from '../../src/world/route';
import {getVehicleDefinition} from '../../src/vehicles/definitions';
import {DEFAULT_BINDINGS} from '../../src/app/settings';
import {decodeSave} from '../../src/storage';
import type {GameSnapshot} from '../../src/storage';
import type {VehicleState} from '../../src/vehicles';
import type {RenderingProfile} from '../../src/render/profile-rendering';
import type {TransCanadaGame} from '../../src/app/game';
declare global {interface Window {__tcr:{snapshot:()=>GameSnapshot<VehicleState>;driveTelemetry:()=>ReturnType<TransCanadaGame['driveTelemetry']>;diagnostics:()=>{mode:string;rivals:number;canProfileRendering:boolean;render:{api:string;trees:number;particles:number};clockSteps:number};profileRendering:()=>Promise<RenderingProfile>}}}
export async function attachStartupOnFailure(page: Page, info: TestInfo): Promise<void> {
 if(info.status===info.expectedStatus||page.isClosed())return;
 const startup=await page.evaluate(()=>performance.getEntriesByType('mark').filter(mark=>mark.name.startsWith('tcr-startup:')||mark.name.startsWith('tcr-scene-readiness:')||mark.name.startsWith('tcr-pilot-startup:')).map(mark=>({name:mark.name,startTime:mark.startTime,detail:(mark as PerformanceMark).detail}))).catch(()=>null);
 if(startup?.length)await info.attach('startup-readiness-at-failure',{body:JSON.stringify(startup),contentType:'application/json'});
}
export async function ready(page:Page,quality='Low',url='/?diagnostics'){
 await page.addInitScript(preset=>localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:preset,api:'webgl2',targetFps:30,reducedMotion:true})),quality);
 await page.goto(url);await expect(page.getByRole('button',{name:/Start driving/})).toBeEnabled();
 await started(page);
}
/** How long the drive may take in real time. A browser that draws in software (Firefox and WebKit with no graphics card) covers far less road in the same seconds, so the cross-browser checks give it longer. */
const DRIVE_TIMEOUT_MS=Number(process.env.TCR_DRIVE_TIMEOUT_MS??0)||null;
/** The stretch of road the drive asks for, in simulated seconds; the same checks ask for a shorter one where drawing is slow. */
const DRIVE_SIM_SECONDS=Number(process.env.TCR_DRIVE_SIM_SECONDS??8.5);
/** The game has started. Drawn by the processor, the first shaders alone can take most of a minute, after a reload too. */
export const started=(page:Page)=>expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object').catch(()=>false),{timeout:100_000}).toBe(true);
export async function readBrowserSave(page: Page, databaseName: string, datasetId: string, routeHash: string) {
 const text = await page.evaluate(name => new Promise<string>((resolve, reject) => {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => open.transaction!.abort();
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
   const db = open.result;
   if (!db.objectStoreNames.contains('snapshots')) {
    db.close();
    reject(new Error('Browser save storage has no snapshots store'));
    return;
   }
   const tx = db.transaction('snapshots', 'readonly');
   const request = tx.objectStore('snapshots').get('current');
   tx.oncomplete = () => { db.close(); resolve(typeof request.result === 'string' ? request.result : ''); };
   tx.onabort = () => { db.close(); reject(tx.error); };
  };
 }), databaseName);
 return decodeSave<VehicleState>(text, {datasetId, routeHash});
}
/** Read-only production geometry guides real keyboard input. Use the actual
 * speed-limiter controls for a40km/h departure, then brake to a stable stop.
 * The previous100km/h departure exceeded the initial bend's safe entry speed.
 * Original movement, clock, safe-save and restore assertions remain intact.
 */
interface DriveSample {
 timeMs:number;chainageM:number;distanceFromCentreM:number;headingErrorRad:number;
 speedMps:number;lateralSpeedMps:number;groundedWheels:number;steer:string|null;
}
interface DriveOptions {
 brakeAfterM:number;driveTimeoutMs?:number;limiterKph?:number;followRightLane?:boolean;trace?:DriveSample[];direction?:1|-1;stopOnPause?:boolean;
 route?:WorldRoute;
}
/** A race starts with a countdown (src/race/race-start.ts): nobody can drive before GO. Free drive has started already. */
export async function waitForRaceStart(page:Page){await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().raceStart.started),{timeout:30_000}).toBe(true);}
export async function driveAlongProductionRoad(page:Page,options?:DriveOptions){
 await waitForRaceStart(page);
 let route=options?.route;
 if(!route){
  const outDir=process.env.TCR_BROWSER_DIST??'dist';
  const manifest=JSON.parse(readFileSync(join(outDir,'world/route-manifest.json'),'utf8')) as WorldManifest;
  route=new WorldRoute(JSON.parse(readFileSync(join(outDir,manifest.route.url),'utf8')) as RoutePackage);
 }
 const held=new Set<string>(),trace=options?.trace??[];
 const setKey=async(key:string,down:boolean)=>{if(down===held.has(key))return;if(down){held.add(key);await page.keyboard.down(key);}else{held.delete(key);await page.keyboard.up(key);}};
 const initial=await page.evaluate(()=>window.__tcr.driveTelemetry());
 const limiterKph=options?.limiterKph??(options?30:40);
 for(let target=initial.limiterTargetMps;target>limiterKph/3.6+.001;target-=10/3.6)await page.keyboard.press(DEFAULT_BINDINGS.targetDown);
 for(let target=initial.limiterTargetMps;target<limiterKph/3.6-.001;target+=10/3.6)await page.keyboard.press(DEFAULT_BINDINGS.targetUp);
 if(!initial.limiterEnabled)await page.keyboard.press(DEFAULT_BINDINGS.limiter);
 expect((await page.evaluate(()=>window.__tcr.driveTelemetry())).limiterEnabled).toBe(true);
 // The short default drive is timed in simulated seconds: a renderer that cannot keep up plays in slow motion (src/app/timing.ts).
 const start=performance.now();let braking=false,driven=0;const direction=options?.direction??1;
 try{while(performance.now()-start<(options?.driveTimeoutMs??DRIVE_TIMEOUT_MS??(options?20000:45000))&&driven<DRIVE_SIM_SECONDS){
  const elapsed=performance.now()-start,state=await page.evaluate(()=>window.__tcr.driveTelemetry());
  if(!options)driven=state.elapsedS-initial.elapsedS;
  if(state.paused&&options?.stopOnPause)break;
  if(state.paused)throw new Error(`Unexpected pause while driving at wall-clock ${elapsed.toFixed(0)}ms, simulation ${state.elapsedS.toFixed(3)}s, position x=${state.x.toFixed(2)},z=${state.z.toFixed(2)}, progressM=${state.progressM.toFixed(2)}, mode=${state.mode}`);
  const v=state,p=route.project(v.x,v.z,v.progressM,150),lookahead=Math.max(8,Math.abs(v.speedMps)*.9),target=route.sample(Math.max(0,Math.min(route.length,p.chainage+direction*lookahead)));
  const laneOffset=direction*Math.min(2.2,target.width*.23)*(options&&!options.followRightLane?Math.max(0,1-p.chainage/24):1),x=target.x+Math.cos(target.heading)*laneOffset,z=target.z-Math.sin(target.heading)*laneOffset;
  const error=Math.atan2(Math.sin(Math.atan2(x-v.x,z-v.z)-v.heading),Math.cos(Math.atan2(x-v.x,z-v.z)-v.heading));
  const desired=Math.atan2(2*getVehicleDefinition(v.definitionId).wheelbaseM*Math.sin(error),lookahead),correction=desired-v.steeringAngleRad;
  const steer=correction>.025?'KeyD':correction<-.025?'KeyA':null;
  braking=braking||(options?direction*(p.chainage-options.brakeAfterM)>=0:driven>=2.2);
  await setKey('KeyA',steer==='KeyA');await setKey('KeyD',steer==='KeyD');await setKey('KeyW',!braking);await setKey('KeyS',braking);
  trace.push({timeMs:elapsed,chainageM:p.chainage,distanceFromCentreM:p.distance,headingErrorRad:error,speedMps:v.speedMps,lateralSpeedMps:v.lateralSpeedMps,groundedWheels:v.groundedWheels,steer});
  // Stop as soon as the car is at rest after braking: holding the brake while stopped selects reverse (src/app/drive-direction.ts).
  if(braking&&Math.abs(v.speedMps)<.25&&Math.abs(v.lateralSpeedMps)<.25&&v.groundedWheels>=3)break;
  await page.waitForTimeout(70);
 }}finally{for(const key of [...held])await setKey(key,false);}
 return trace;
}

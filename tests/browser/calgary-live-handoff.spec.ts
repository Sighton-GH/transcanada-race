import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { decodeSave, encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition, type VehicleState } from '../../src/vehicles';
import type { NationalManifest } from '../../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';
const DB = 'transcanada-race-handoff-pilot-saves';
const URL_PATH = '/?diagnostics&stream-pilot';
const opening = process.env.TCR_CYPRESS_FIXTURE === 'opening-handoff';
const hopeBridge = process.env.TCR_CYPRESS_FIXTURE === 'hope-bridge-road';
const location = hopeBridge ? 'Hope bridge and exposed road' : opening ? 'Cypress opening' : 'Calgary';
const diagnostics = (page: Page) => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
function fixture(){
  const root = process.env.TCR_BROWSER_DIST!;
  const read = (path:string) => JSON.parse(readFileSync(join(root,path),'utf8'));
  const manifest = read('world/route-manifest.json') as WorldManifest;
  const route = new WorldRoute(read(manifest.route.url) as RoutePackage);
  const tiles = (read('world/stream-pilot/manifest.json') as NationalManifest).tiles;
  if (hopeBridge) {
    expect(route.id).toBe('hope-corridor-development-a463a80a8de5f47a');
    expect(route.data.nationalChainageOffsetMetres).toBe(12824.261580032246);
    expect(tiles[1]!.startChainage + route.data.nationalChainageOffsetMetres!).toBe(12977.118273909557);
  } else {
    expect(route.id).toBe(opening ? 'horseshoe-cypress-second-bridge-handoff-v1' : 'calgary-exposed-pilot-9ead26fe6713f0e6');
  }
  expect(route.fullRouteComplete).toBe(false);
  expect(tiles).toHaveLength(3);
  return {route, tiles, hash:manifest.route.sha256};
}
async function seed(page:Page, {route, hash}:ReturnType<typeof fixture>, station:number, direction:1|-1){
  const def=getVehicleDefinition('atlas-v16'), p=route.sample(station);
  const lane=direction*Math.min(2.2,p.width*.23);
  const vehicle=createVehicleState(def,{x:p.x+Math.cos(p.heading)*lane,y:p.y+ROAD_SURFACE_RISE_M+def.cogHeightM,z:p.z-Math.sin(p.heading)*lane});
  vehicle.heading=p.heading+(direction<0?Math.PI:0);
  const campaign=createCampaign({carId:def.id,mode:'free-drive',seed:0xaca2026,initialWeather:'clear',canonicalChainageOffsetM:route.data.nationalChainageOffsetMetres});
  campaign.traffic.density=0; // No ambient traffic in this scripted isolated seam drive.
  Object.assign(campaign,{progressM:station,validatedProgressM:station,paused:true,datasetId:route.id,routeHash:hash});
  const text=await encodeSave({schemaVersion:1,releaseId:'development-v0.1',datasetId:route.id,routeHash:hash,campaign,vehicle,globalPosition:route.frame.toGlobal(vehicle.position),settingsRef:'settings:v1'});
  await page.route('**/calgary-handoff-seed', route=>route.fulfill({contentType:'text/html',body:''}),{times:1});
  await page.goto('/calgary-handoff-seed');
  await page.evaluate(({db,text})=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open(db,1);
    open.onupgradeneeded=()=>open.result.createObjectStore('snapshots');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('snapshots','readwrite');
      tx.objectStore('snapshots').add(text,'current');
      tx.oncomplete=()=>{db.close();resolve();}; tx.onabort=()=>{db.close();reject(tx.error);};};
  }),{db:DB,text});
}
async function readCurrent(page:Page){
  return page.evaluate(db=>new Promise<string>((resolve,reject)=>{
    const open=indexedDB.open(db,1); open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('snapshots','readonly'),request=tx.objectStore('snapshots').get('current');
      tx.oncomplete=()=>{db.close();resolve(request.result);};tx.onabort=()=>{db.close();reject(tx.error);};};
  }),DB);
}
const waitForDrive = async (page:Page) => {await expect.poll(async ()=>(await diagnostics(page)).readyToDrive).toBe(true);};

test.beforeEach(async ({browser, browserName, page}, info) => {
  if(browserName !== 'chromium' || (!hopeBridge && !opening && process.env.TCR_CYPRESS_FIXTURE !== 'calgary-handoff'))test.skip(true, 'Isolated live handoff build.');
  if(hopeBridge)await page.setViewportSize({width:800,height:500});
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('handoff-environment', {body: JSON.stringify({chromium: browser.version(), renderer, viewport: page.viewportSize(), quality: 'Minimum'}), contentType: 'application/json'});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /^(?!.*(swiftshader|llvmpipe|softpipe|software)).+$/i : /SwiftShader/i);
  } finally { await cdp.detach(); }
});
test.afterEach(async ({page}, info) => {
  await attachStartupOnFailure(page, info);
  if(info.status!==info.expectedStatus&&!page.isClosed()){
    const observed=await page.evaluate(()=>typeof window.__tcr==='object'?window.__tcr.diagnostics():null).catch(()=>null);
    if(observed)await info.attach('handoff-diagnostics-at-failure',{body:JSON.stringify(observed),contentType:'application/json'});
  }
});

for(const scenario of ['eastbound','westbound','missing-east'] as const){
  test(`G03/G06/G09/G12/G16/G22 ${location} live handoff ${scenario}`, async ({page},info)=>{
    test.setTimeout(180_000);
    const world=fixture(),direction=scenario==='westbound'?-1:1, missing=scenario==='missing-east';
    const [west,middle,east]=world.tiles as readonly [typeof world.tiles[number],typeof world.tiles[number],typeof world.tiles[number]];
    const startTile=hopeBridge && direction>0 ? west : opening && direction<0 ? east : middle;
    const target=direction>0 ? hopeBridge ? middle : east : opening ? middle : west;
    const seam=direction>0 ? target.startChainage : startTile.startChainage, from=seam-58*direction;
    const requested:string[]=[],errors:string[]=[];
    page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/world/stream-pilot/')&&path.endsWith('.bin'))requested.push(path);});
    page.on('pageerror',error=>errors.push(error.message));
    if(missing)await page.route(`**/${target.path}`,mock=>mock.fulfill({status:404,body:'test-only missing handoff tile'}));
    await seed(page,world,from,direction);
    await ready(page,'Minimum',URL_PATH);
    expect((await diagnostics(page)).streamingPilot?.ids).toEqual([west.id]);
    expect(await page.evaluate(()=>performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
    await page.getByRole('button',{name:/Continue journey/}).click();
    await waitForDrive(page);
    expect((await diagnostics(page)).streamingPilot?.ids).toEqual([startTile.id]);
    const originalSave=missing?await readCurrent(page):undefined;
    const firstLiveRequest=requested.length;
    const trace:Awaited<ReturnType<typeof driveAlongProductionRoad>>=[];
    try{await driveAlongProductionRoad(page,{brakeAfterM:seam+direction*54,direction,driveTimeoutMs:45_000,followRightLane:true,stopOnPause:missing||hopeBridge,
      ...(hopeBridge?{limiterKph:20}:{}),trace});}
    finally{await info.attach('handoff-trace',{body:JSON.stringify({scenario,seam,from,requested,trace,final:await diagnostics(page)}),contentType:'application/json'});}
    const observed=await diagnostics(page), driven=await page.evaluate(()=>window.__tcr.driveTelemetry());
    expect(observed.stalls).toBe(0); expect(observed.errors).toBe(0); expect(errors).toEqual([]);
    expect(requested.slice(firstLiveRequest)).toEqual(['/'+target.path]);
    if(missing){
      await expect(page.getByRole('dialog')).toContainText('Road ahead is unavailable.');
      await expect.poll(async()=> (await diagnostics(page)).streamingPilot?.coverageError).toContain('National package unavailable (404)');
      expect((await diagnostics(page)).streamingPilot?.ids).toEqual([startTile.id]);
      expect(driven.progressM).toBeGreaterThan(from); expect(driven.progressM).toBeLessThan(seam-7);
      expect(driven.groundedWheels).toBe(4); expect(driven.paused).toBe(true);
      const before=await readCurrent(page);
      expect(before).toBe(originalSave);
      await page.getByRole('button',{name:'Continue driving',exact:false}).click();
      await expect(page.getByRole('dialog')).toContainText('National package unavailable (404)');
      const retried=await diagnostics(page);
      expect(retried.clockSteps).toBe(observed.clockSteps);
      expect(retried.physicsPosition).toEqual(observed.physicsPosition);
      expect(await page.evaluate(()=>window.__tcr.driveTelemetry())).toEqual(driven);
      expect(await readCurrent(page)).toBe(before);
      return;
    }
    expect(observed.streamingPilot?.peakInstalledTiles).toBe(2);
    expect(observed.streamingPilot?.ids).toEqual([target.id]);
    expect(observed.streamingPilot?.currentTileId).toBe(target.id);
    expect(direction*(driven.progressM-seam)).toBeGreaterThan(50);
    expect(driven.groundedWheels).toBe(4); expect(Math.abs(driven.speedMps)).toBeLessThan(.5);
    expect((await page.evaluate(() => window.__tcr.snapshot())).vehicle.destroyed).toBe(false);
    const near=trace.filter(item=>Math.abs(item.chainageM-seam)<=4);
    expect(near.length).toBeGreaterThan(2); expect(near.every(item=>item.groundedWheels===4)).toBe(true);
    if(direction<0)return;
    await page.screenshot({path:info.outputPath('calgary-live-handoff.jpg'),type:'jpeg',quality:85});
    await page.getByRole('button',{name:/Pause/}).click();
    await page.getByRole('button',{name:'Save drive',exact:true}).click();
    await expect(page.getByRole('status')).toContainText(/saved/i);
    const saved=await decodeSave<VehicleState>(await readCurrent(page),{datasetId:world.route.id,routeHash:world.hash});
    await page.reload(); await page.getByRole('button',{name:/Continue journey/}).click(); await waitForDrive(page);
    const mark=await page.evaluate(()=>(performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark|undefined)?.detail as {position:VehicleState['position'];runId:string;elapsedS:number;distanceM:number;clockPaused:boolean}|undefined);
    expect(mark).toMatchObject({runId:saved.campaign.runId,elapsedS:saved.campaign.elapsedS,distanceM:saved.vehicle.distanceM,clockPaused:true});
    const pos=saved.vehicle.position;
    const drift=Math.hypot(mark!.position.x-pos.x,mark!.position.y-pos.y,mark!.position.z-pos.z);
    expect(drift).toBeLessThan(.02); expect((await diagnostics(page)).streamingPilot?.ids).toEqual([target.id]);
    expect((await diagnostics(page)).stalls).toBe(0);
    await info.attach('handoff-restore',{body:JSON.stringify({drift,mark,savedProgressM:saved.campaign.progressM,requested}),contentType:'application/json'});
  });
}
test(`G03 ${location} live handoff refuses to load without the opt-in query`,async({page})=>{
  await page.goto('/?diagnostics'); await expect(page.getByRole('dialog')).toContainText('This development fixture requires ?stream-pilot.');
  expect(await page.evaluate(()=>typeof window.__tcr)).toBe('undefined');
});

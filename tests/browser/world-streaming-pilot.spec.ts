import {expect,test} from '@playwright/test';
import type { TransCanadaGame } from '../../src/app/game';
import { driveAlongProductionRoad, ready } from './drive-fixture';

test.afterEach(async({page},info)=>{
 if(info.status===info.expectedStatus)return;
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
 const snapshot=()=>page.evaluate(()=>window.__tcr.snapshot());
 await ready(page,'Minimum','/?diagnostics&stream-pilot');
 const start=await getPilot();
 expect(start).not.toBeNull();
 expect(start!.ids).toEqual(['horseshoe-pilot-00','horseshoe-pilot-01']);
 expect(start!.currentTileId).toBe(start!.ids[0]);
 expect(start!.seamM).toBeGreaterThan(0);
 expect(start!.originShifts).toBe(0);
 const tileRequests=requests.filter(p=>p.endsWith('.bin'));
 expect(tileRequests).toHaveLength(2);
 expect(new Set(tileRequests).size).toBe(2);
 await page.getByRole('button',{name:/Start driving/}).click();
 await page.locator('#start-mode').selectOption('campaign');
 await page.getByRole('button',{name:/Begin the drive/}).click();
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
 await page.reload();
 await page.getByRole('button',{name:/Continue journey/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().paused)).toBe(false);
 const loaded=await snapshot();
 expect(loaded.campaign.runId).toBe(saved.campaign.runId);
 expect(loaded.campaign.rivals.map(r=>r.id)).toEqual(saved.campaign.rivals.map(r=>r.id));
 expect(loaded.campaign.validatedProgressM).toBeGreaterThanOrEqual(saved.campaign.validatedProgressM);
 expect(Math.abs(loaded.vehicle.distanceM-saved.vehicle.distanceM)).toBeLessThan(2);
 expect((await getPilot())!.currentTileId).toBe(start!.ids[1]);
 expect(errors).toEqual([]);
});

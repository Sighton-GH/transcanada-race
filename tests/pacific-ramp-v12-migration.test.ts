import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {linkPlans} from '../src/world/road-links';
import {PACIFIC_V12_ROWS} from '../src/world/generated/pacific-ramp-v12';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race';
import {carriagewayLayout} from '../src/world/carriageway';
import {westboundAt} from '../src/world/westbound';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

it('relocates v12 saves and replays on both Pacific Way ramps exactly once, without moving the through road',async()=>{
 const race=await raceWorld(),r=race.route,section=race.sections.find(s=>s.world.route.id==='hwy1-cache-creek-kamloops-dev-v1')!,local=section.world.route,transform=local.frame.transformTo(r.frame);
 const group=linkPlans(local,76740,78374).find(g=>g.spec.id==='367-77557')!,misses:unknown[]=[];let n=0;
 for(const id of ['r15','r16']){
  const plan=group.links.find(l=>l.spec.id===id)!,old=PACIFIC_V12_ROWS[id]!;
  expect(old).toHaveLength(plan.rows.length);
  for(let i=1;i<plan.rows.length-1;i++){
   const row=plan.rows[i]!,a=old[i]!;if(row.beside||Math.abs(row.y-a[1])<.1)continue;
   const offset=(row.laneLeft+row.laneRight)/2;
   const point=transform.point({x:row.x+row.nx*offset,y:a[1]+a[2]*offset+.8,z:row.z+row.nz*offset}),wanted=transform.point({x:row.x+row.nx*offset,y:row.y+row.tilt*offset+.8,z:row.z+row.nz*offset});
   const car=createVehicleState('atlas-v16',point),campaign=createCampaign({carId:car.definitionId});campaign.progressM=row.s+section.offsetM;
   const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:12,releaseId:'v12',datasetId:r.id,routeHash:'v12',campaign,vehicle:car,globalPosition:r.frame.toGlobal(point),settingsRef:'settings'};save.recovery=structuredClone(save);
   const replayCar:ReplayVehicle={id:'player',carId:car.definitionId,...point,heading:0,speedMps:10,steer:0,wheelAngle:0,damage:0},replay={canyonVersion:12,frames:[{progressM:campaign.progressM,vehicles:[replayCar]}]} as ReplayData;
   migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);
   const q=save.vehicle.position,error=Math.hypot(q.x-wanted.x,q.y-wanted.y,q.z-wanted.z);
   if(error>.035)misses.push({id,i,s:row.s,error,expected:wanted,actual:q});
   expect(save.recovery!.vehicle.position).toEqual(q);expect(Math.hypot(q.x-replayCar.x,q.y-replayCar.y,q.z-replayCar.z)).toBeLessThan(1e-5);expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
   const once=structuredClone(save),replayOnce=structuredClone(replay);migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);expect(save).toEqual(once);expect(replay).toEqual(replayOnce);n++;
  }
 }
 console.log({n,misses});expect(n).toBeGreaterThan(20);expect(misses).toEqual([]);
 // Both carriageways and a pose high above the ramp are not ramp saves.
 for(const s of [77700,77730,77750,77780,77820]){
  const p=local.sample(s),w=westboundAt(local,s)!,at=s+section.offsetM;
  for(const base of [p,w])for(const d of carriagewayLayout(base.width).laneCentresM){
   const off=base===w?-d:d,point=transform.point({x:base.x+Math.cos(base.heading)*off,y:base.y+.8,z:base.z-Math.sin(base.heading)*off});
   const car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:base.heading,speedMps:10,steer:0,wheelAngle:0,damage:0},before={...car};
   migrateCanyonReplay(r,{canyonVersion:12,frames:[{progressM:at,vehicles:[car]}]} as ReplayData);expect(car).toEqual(before);
  }
 }
 const row=group.links.find(l=>l.spec.id==='r15')!.rows[53]!,point=transform.point({x:row.x,y:row.y+20,z:row.z}),car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0},before={...car};
 migrateCanyonReplay(r,{canyonVersion:12,frames:[{progressM:row.s+section.offsetM,vehicles:[car]}]} as ReplayData);expect(car).toEqual(before);
},60000);

it('stamps the migrated geometry source on the save, recovery and replay before they can be exported again',async()=>{
 const race=await raceWorld(),r=race.route,point=r.sample(50000),car=createVehicleState('atlas-v16',{x:point.x,y:point.y+.8,z:point.z}),campaign=createCampaign({carId:car.definitionId});
 campaign.progressM=50000;
 const old='1111111111111111111111111111111111111111',current='2222222222222222222222222222222222222222',other='3333333333333333333333333333333333333333';
 const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:12,sourceRevision:old,releaseId:'v12',datasetId:r.id,routeHash:'v12',campaign,vehicle:car,globalPosition:r.frame.toGlobal(car.position),settingsRef:'settings'};save.recovery=structuredClone(save);
 const replayCar:ReplayVehicle={id:'player',carId:car.definitionId,...car.position,heading:point.heading,speedMps:10,steer:0,wheelAngle:0,damage:0},replay={sourceRevision:old,canyonVersion:12,frames:[{progressM:50000,vehicles:[replayCar]}]} as ReplayData;
 migrateCanyonSave(r,save,current);migrateCanyonReplay(r,replay,current);
 expect(save.sourceRevision).toBe(current);expect(save.recovery!.sourceRevision).toBe(current);expect(replay.sourceRevision).toBe(current);
 expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(save.recovery!.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
 const unnamed=structuredClone(save),unnamedReplay=structuredClone(replay);unnamed.canyonVersion=12;unnamed.recovery!.canyonVersion=12;unnamedReplay.canyonVersion=12;migrateCanyonSave(r,unnamed);migrateCanyonReplay(r,unnamedReplay);expect(unnamed.sourceRevision).toBeUndefined();expect(unnamed.recovery!.sourceRevision).toBeUndefined();expect(unnamedReplay.sourceRevision).toBeUndefined();
 const before=structuredClone(save),record=structuredClone(replay);migrateCanyonSave(r,save,other);migrateCanyonReplay(r,replay,other);expect(save).toEqual(before);expect(replay).toEqual(record);
},60000);

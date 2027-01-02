import {portV15Groups,portV15Main} from '../src/world/port-lanes-v15-history';
import {migratePortNorthCollectorPose} from '../src/world/port-collector-north-migration';
import {migratePortLanesPose} from '../src/world/port-lanes-migration';
import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {linkPlans,groupIndex,highwaySide,LINK_CLEARANCE_M,LINK_DECK_M} from '../src/world/road-links';
import {PORT_NORTH_V14_ROWS} from '../src/world/generated/port-collector-north-v14';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import {carriagewayLayout} from '../src/world/carriageway';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

it('keeps the mapped collector level over Mary Hill Bypass and clears the lower road',async()=>{
 const race=await raceWorld(),r=race.sections[0]!.world.route,g=linkPlans(r,43500,44600).find(g=>g.spec.id==='44-45279')!,index=groupIndex(g);
 const east=g.links.find(l=>l.spec.id==='r310')!,lower=g.links.find(l=>l.spec.id==='c376.1')!;
 expect(east.grade).toBeLessThan(.08);expect(lower.grade).toBeLessThan(.08);
 let tested=0,minimum=Infinity;
 for(const row of east.rows.filter(row=>row.s>=44235&&row.s<=44330)){
  expect(Math.abs(row.y-highwaySide(r,row.s,1).height)).toBeLessThan(.16);
  for(const o of Array.from({length:Math.ceil(row.right-row.left)+1},(_,i)=>row.left+(row.right-row.left)*i/Math.ceil(row.right-row.left)))for(const hit of index.at(row.x+row.nx*o,row.z+row.nz*o,.1,east))if(hit.plan===lower){
   const clearance=row.y+row.tilt*o-hit.y-LINK_DECK_M.ramp;minimum=Math.min(minimum,clearance);tested++;
  }
 }
 console.log({minimum,tested});expect(tested).toBeGreaterThan(25);expect(minimum).toBeGreaterThan(LINK_CLEARANCE_M-.12);
},60000);

it('migrates v14 saved and recorded north-approach and lower road poses to the same horizontal pavement exactly once',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(route.frame),group=portV15Groups(r).find(g=>g.spec.id==='44-45279')!,misses:unknown[]=[];let n=0;
 for(const [id,old] of Object.entries(PORT_NORTH_V14_ROWS)){
  const plan=group.links.find(l=>l.spec.id===id)!;expect(old).toHaveLength(plan.rows.length);
  for(let i=1;i<old.length-1;i++){
   const a=old[i]!,row=plan.rows[i]!;if(Math.abs(row.y-a[1])<.025)continue;
   expect(Math.abs(a[0]-row.u)).toBeLessThan(.001);
   const offset=(row.laneLeft+row.laneRight)/2,point=transform.point({x:row.x+row.nx*offset,z:row.z+row.nz*offset,y:a[1]+a[2]*offset+.8}),wanted=transform.point({x:row.x+row.nx*offset,z:row.z+row.nz*offset,y:row.y+row.tilt*offset+.8});
   const car=createVehicleState('atlas-v16',point),campaign=createCampaign({carId:car.definitionId});campaign.progressM=row.s+section.offsetM;
   const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:14,sourceRevision:'c82c80fbfe83dfbf201a48691cf52353b3d1012c',releaseId:'v14',datasetId:route.id,routeHash:'v14',campaign,vehicle:car,globalPosition:route.frame.toGlobal(point),settingsRef:'settings'};save.recovery=structuredClone(save);
   const recorded:ReplayVehicle={id:'player',carId:car.definitionId,...point,heading:car.heading,speedMps:12,steer:0,wheelAngle:0,damage:0},replay={canyonVersion:14,frames:[{progressM:campaign.progressM,vehicles:[recorded]}]} as ReplayData;
   const intermediate={...point};migratePortNorthCollectorPose(route,campaign.progressM,intermediate,{});expect(Math.hypot(intermediate.x-wanted.x,intermediate.y-wanted.y,intermediate.z-wanted.z)).toBeLessThan(.04);
   const final={...intermediate};migratePortLanesPose(route,campaign.progressM,final,{heading:car.heading});
   migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
   const p=save.vehicle.position,error=Math.hypot(p.x-final.x,p.y-final.y,p.z-final.z);
   if(error>.04)misses.push({id,i,s:row.s,error,dy:p.y-point.y});
   expect(p).toEqual(save.recovery!.vehicle.position);expect(Math.hypot(recorded.x-p.x,recorded.y-p.y,recorded.z-p.z)).toBeLessThan(1e-5);
   expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);const once=structuredClone(save),onceReplay=structuredClone(replay);migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);expect(save).toEqual(once);expect(replay).toEqual(onceReplay);n++;
  }
 }
 console.log({n,misses});expect(n).toBeGreaterThan(30);expect(misses).toEqual([]);
 // Through lanes sharing the same station but not the moved surface stay put.
 for(const s of [43860,44100,44255,44270,44285,44320,44400]){
  const p=r.sample(s),main=portV15Main(s)!;
  for(const side of [1,-1] as const)for(const d of carriagewayLayout(main[side===1?0:1]).laneCentresM){
   const off=(side===1?0:main[2])+side*d,point=transform.point({x:p.x+Math.cos(p.heading)*off,y:p.y+(side===1?0:main[3])+.8,z:p.z-Math.sin(p.heading)*off});
   const before={...point};migratePortNorthCollectorPose(route,s+section.offsetM,point,{});expect(point).toEqual(before);
  }
 }
},90000);

it('keeps distant replay actors and a saved service vehicle on the vertically corrected collector',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(route.frame),group=portV15Groups(r).find(g=>g.spec.id==='44-45279')!;
 const plan=group.links.find(l=>l.spec.id==='r310')!,old=PORT_NORTH_V14_ROWS.r310!,i=plan.rows.findIndex((row,i)=>Math.abs(row.y-old[i]![1])>.8),row=plan.rows[i]!,a=old[i]!,at=row.s+section.offsetM;expect(i).toBeGreaterThan(0);
 const point=transform.point({x:row.x,y:a[1]+.8,z:row.z}),expected=transform.point({x:row.x,y:row.y+.8,z:row.z}),car=createVehicleState('atlas-v16',point),rig=createVehicleState('traffic-semi',point),campaign=createCampaign({carId:car.definitionId});campaign.progressM=at;
 car.service.truck={gapM:-8,speedMps:12,side:1,lateralM:3,x:point.x+3,y:point.y,z:point.z-8,heading:car.heading,boom:0};
 const actor:WorldGroundActor={id:'north-collector',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:at,laneOffsetM:20,direction:1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[]};campaign.worldActors=createWorldActors(1);campaign.worldActors.ground=[actor];
 const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:14,releaseId:'v14',datasetId:route.id,routeHash:'v14',campaign,vehicle:car,globalPosition:route.frame.toGlobal(point),settingsRef:'settings'};
 const recorded:ReplayVehicle={id:actor.id,actorKind:'civilian',model:'semi',carId:rig.definitionId,...point,heading:rig.heading,speedMps:12,steer:0,wheelAngle:0,damage:0};
 migrateCanyonSave(route,save);migrateCanyonReplay(route,{canyonVersion:14,frames:[{progressM:at+600,vehicles:[recorded]}]} as ReplayData);
 const intermediate={...point};migratePortNorthCollectorPose(route,at,intermediate,{});expect(Math.hypot(intermediate.x-expected.x,intermediate.y-expected.y,intermediate.z-expected.z)).toBeLessThan(.04);
 const final={...intermediate};migratePortLanesPose(route,at,final,{heading:0});const p=car.position;expect(Math.hypot(p.x-final.x,p.y-final.y,p.z-final.z)).toBeLessThan(.04);expect(rig.position).toEqual(p);expect(Math.hypot(recorded.x-p.x,recorded.y-p.y,recorded.z-p.z)).toBeLessThan(1e-5);
 expect(Math.hypot(car.service.truck!.x-p.x,car.service.truck!.z-p.z)).toBeCloseTo(Math.hypot(3,8),5);expect(car.service.truck!.y-p.y).toBeCloseTo(0,7);expect(Number.isFinite(actor.laneOffsetM)).toBe(true);
},60000);

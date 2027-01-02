import {portV15Groups,portV15Main} from '../src/world/port-lanes-v15-history';
import {migratePortCollectorPose} from '../src/world/port-collector-migration';
import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {linkPlans,groupIndex} from '../src/world/road-links';
import {collectorV13Rows} from '../src/world/port-collector-v13-rows';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import {trafficRoad} from '../src/ai/far-traffic';
import {carriagewayLayout} from '../src/world/carriageway';
import {westboundAt} from '../src/world/westbound';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

it('moves v13 saves and replays from the old split collector pavements onto the joined directional collectors, exactly once',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(route.frame),inverse=route.frame.transformTo(r.frame);
 const group=linkPlans(r,46560,46900).find(g=>g.spec.id==='44-45279')!,index=groupIndex(group),misses:unknown[]=[];let n=0;
 for(const [id,target] of [['r310','r310'],['r311','r310'],['r320','r303'],['r303','r303'],['c565','c565']] as const){
  const rows=collectorV13Rows(id);
  for(let i=2;i<rows.length-2;i+=3){
   const a=rows[i]!,s=a[10];if(s<46560||s>46900)continue;
   const offset=(a[8]+a[9])/2,point=transform.point({x:a[0]+a[3]*offset,z:a[1]+a[4]*offset,y:a[2]+a[5]*offset+.8});
   const car=createVehicleState('atlas-v16',point);car.heading=Math.atan2(-a[4],a[3]);
   const campaign=createCampaign({carId:car.definitionId});campaign.progressM=s+section.offsetM;
   const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:13,releaseId:'v13',sourceRevision:'a560565a186c5934816e21be825293c9c2a2c875',datasetId:route.id,routeHash:'v13',campaign,vehicle:car,globalPosition:route.frame.toGlobal(point),settingsRef:'settings'};save.recovery=structuredClone(save);
   const replayCar:ReplayVehicle={id:'player',carId:car.definitionId,...point,heading:car.heading,speedMps:10,steer:0,wheelAngle:0,damage:0},replay={canyonVersion:13,frames:[{progressM:campaign.progressM,vehicles:[replayCar]}]} as ReplayData;
   migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
   const q=save.vehicle.position,local=inverse.point(q),hits=index.at(local.x,local.z,.2).filter(h=>h.plan.spec.id===target);
   const error=Math.min(...hits.map(h=>Math.abs(local.y-h.y-.8)));
   if(error>.23)misses.push({id,target,i,s,error,dy:q.y-point.y});
   expect(save.recovery!.vehicle.position).toEqual(q);expect(Math.hypot(q.x-replayCar.x,q.y-replayCar.y,q.z-replayCar.z)).toBeLessThan(1e-5);
   expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
   const once=structuredClone(save),replayOnce=structuredClone(replay);migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);expect(save).toEqual(once);expect(replay).toEqual(replayOnce);n++;
  }
 }
 console.log({n,misses});expect(n).toBeGreaterThan(35);expect(misses).toEqual([]);
 // Existing main lanes and a wholly airborne pose were not on the moved ramp.
 for(const s of [46580,46610,46640,46670,46700,46730,46760,46830]){
  const p=r.sample(s),old=portV15Main(s)!;
  for(const side of [1,-1] as const)for(const d of carriagewayLayout(old[side===1?0:1]).laneCentresM){
   const off=(side===1?0:old[2])+side*d,point=transform.point({x:p.x+Math.cos(p.heading)*off,y:p.y+(side===1?0:old[3])+.8,z:p.z-Math.sin(p.heading)*off});
   const before={...point};migratePortCollectorPose(route,s+section.offsetM,point,{heading:p.heading});expect(point).toEqual(before);
  }
 }
 const a=collectorV13Rows('r310')[600]!,point=transform.point({x:a[0],y:a[2]+30,z:a[1]}),car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0},before={...car};
 migrateCanyonReplay(route,{canyonVersion:13,frames:[{progressM:a[10]+section.offsetM,vehicles:[car]}]} as ReplayData);expect(car).toEqual(before);
},90000);

it('keeps a displaced saved rival, physical rig, replay actor and relative support truck consistent',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(route.frame);
 const a=collectorV13Rows('r310').find(a=>a[10]>46622&&a[10]<46632)!,s=a[10],at=s+section.offsetM;
 const point=transform.point({x:a[0],y:a[2]+.8,z:a[1]}),rig=createVehicleState('traffic-semi',point);rig.heading=Math.atan2(-a[4],a[3]);rig.speedMps=12;rig.angularVelocity={x:.1,y:.2,z:.3};rig.trailerPoses=[0,.2,-8,0,0,0,1,3,0,12,.1,.2,.3,0,0,0,0];
 const campaign=createCampaign({carId:'atlas-v16'});campaign.progressM=at;const v=createVehicleState('atlas-v16',point);v.heading=rig.heading;
 v.service.truck={gapM:-8,speedMps:12,side:1,lateralM:3,x:point.x+3,y:point.y,z:point.z-8,heading:v.heading,boom:0};
 const world=campaign.worldActors=createWorldActors(1),actor:WorldGroundActor={id:'collector-truck',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:at,laneOffsetM:20,direction:1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[],laneLimitsM:[-25,25]};world.ground=[actor];
 const rival=campaign.rivals[0];expect(rival).toBeDefined();rival!.progressM=at;rival!.vehicle=createVehicleState(rival!.carId,point);rival!.vehicle.heading=rig.heading;
 const save:GameSnapshot<VehicleState>={canyonVersion:13,schemaVersion:1,releaseId:'v13',datasetId:route.id,routeHash:'v13',campaign,vehicle:v,globalPosition:route.frame.toGlobal(v.position),settingsRef:'settings'};save.recovery=structuredClone(save);
 const recorded:ReplayVehicle={id:actor.id,actorKind:'civilian',model:'semi',carId:rig.definitionId,...point,heading:rig.heading,speedMps:12,steer:0,wheelAngle:0,damage:0,velocity:{x:3,y:0,z:12}};const replay={canyonVersion:13,frames:[{progressM:at+600,vehicles:[recorded]}]} as ReplayData;
 const original=structuredClone(rig),truckBefore=structuredClone(v.service.truck);
 migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
 const position=actor.vehicle.position,sample=trafficRoad(route,at,1);
 expect(Math.abs(position.y-point.y)).toBeGreaterThan(1);expect(position).toEqual(v.position);expect(position).toEqual(rival!.vehicle.position);
 expect(actor.laneOffsetM).toBeCloseTo((position.x-sample.x)*Math.cos(sample.heading)-(position.z-sample.z)*Math.sin(sample.heading),6);expect(actor.laneLimitsM).toBeUndefined();expect(actor.direction).toBe(1);
 expect(rig.speedMps).toBe(original.speedMps);expect(rig.trailerPoses!.slice(0,7)).toEqual(original.trailerPoses!.slice(0,7));
 expect(Math.hypot(recorded.velocity!.x,recorded.velocity!.z)).toBeCloseTo(Math.hypot(3,12),8);
 expect(Math.hypot(rig.angularVelocity!.x,rig.angularVelocity!.z)).toBeCloseTo(Math.hypot(original.angularVelocity!.x,original.angularVelocity!.z),8);
 expect(Math.hypot(v.service.truck!.x-v.position.x,v.service.truck!.z-v.position.z)).toBeCloseTo(Math.hypot(truckBefore.x-point.x,truckBefore.z-point.z),8);
 expect(v.service.truck!.y-v.position.y).toBeCloseTo(truckBefore.y-point.y,8);expect(v.service.truck!.heading-v.heading).toBeCloseTo(truckBefore.heading-original.heading,8);
 expect(Math.hypot(recorded.x-position.x,recorded.y-position.y,recorded.z-position.z)).toBeLessThan(.02);expect(save.recovery!.campaign.worldActors!.ground[0]!.vehicle.position).toEqual(position);
},60000);

it('checks the old linked roads affected indirectly by the new fit across the complete group',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(route.frame),inverse=route.frame.transformTo(r.frame);
 const group=linkPlans(r,43000,48900).find(g=>g.spec.id==='44-45279')!,index=groupIndex(group),misses:unknown[]=[];let n=0;
 for(const id of ['r302','r312','r321','p10','p29','p113','r305']){
  const plan=portV15Groups(r,14).find(g=>g.spec.id===group.spec.id)!.links.find(l=>l.spec.id===id)!,rows=collectorV13Rows(id);
  expect(rows).toHaveLength(plan.rows.length);
  for(let i=2;i<rows.length-2;i+=Math.max(3,Math.floor(rows.length/40))){
   const a=rows[i]!,newRow=plan.rows[i]!,s=a[10];if(Math.abs(a[2]-newRow.y)<.05)continue;
   const offset=(a[8]+a[9])/2,point=transform.point({x:a[0]+a[3]*offset,z:a[1]+a[4]*offset,y:a[2]+a[5]*offset+.8});
   const car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:Math.atan2(-a[4],a[3]),speedMps:10,steer:0,wheelAngle:0,damage:0};
   migrateCanyonReplay(route,{canyonVersion:13,frames:[{progressM:s+section.offsetM,vehicles:[car]}]} as ReplayData);
   const p=inverse.point(car),hits=index.at(p.x,p.z,.25).filter(h=>h.plan.spec.id===id),error=Math.min(...hits.map(h=>Math.abs(p.y-h.y-.8)));
   if(error>.23)misses.push({id,i,s,error,dy:car.y-point.y});n++;
  }
 }
 console.log({n,misses});expect(n).toBeGreaterThan(30);expect(misses).toEqual([]);
},60000);

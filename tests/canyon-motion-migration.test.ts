import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { alignments } from '../src/world/generated/alignments';
import { migrateCanyonSave, migrateCanyonReplay, oldRoad } from '../src/world/canyon-migration';
import { prepareHopeCorridor, easeCorridor, WorldRoute, type RoutePackage } from '../src/world/route';
import { createVehicleState } from '../src/vehicles';
import { createCampaign } from '../src/race/campaign';
import type { GameSnapshot } from '../src/storage/save';
import { createWorldActors, type WorldGroundActor } from '../src/ai/world-actors';
import { captureVehiclePresentation } from '../src/render/replay-vehicle';
import type { ReplayData, ReplayVehicle } from '../src/race/replay';
import type { VehicleState } from '../src/vehicles/types';

function fixture(){
  const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage;
  const source = new WorldRoute(structuredClone(data));
  prepareHopeCorridor(data); easeCorridor(data);
  const route = new WorldRoute(data,source), old = oldRoad(route,source);
  // Pick a real surveyed alignment station with a nontrivial heading correction.
  let station=0, turn=0;
  for(const span of alignments[route.id] ?? []) for(let s=span.from+20;s<span.to-20;s+=100){
    const difference=route.sample(s).heading-old.sample(s).heading;
    if(Math.abs(Math.sin(difference))>Math.abs(Math.sin(turn))){turn=difference;station=s;}
  }
  expect(Math.abs(Math.sin(turn))).toBeGreaterThan(.02);
  const p=old.sample(station), car=createVehicleState('atlas-v16',{x:p.x,y:p.y+.8,z:p.z});
  car.heading=p.heading;
  const campaign=createCampaign({carId:car.definitionId}); campaign.progressM=station;
  const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:1,releaseId:'legacy-alignment-fixture',datasetId:route.id,routeHash:'legacy-fixture',campaign,vehicle:car,globalPosition:old.frame.toGlobal(car.position),settingsRef:'settings-v1'};
  return {route,save,turn,station};
}

it('rotates saved world angular velocity with the corrected legacy road pose and only once',()=>{
  const {route,save,turn,station}=fixture(), car=save.vehicle;
  car.angularVelocity={x:2,y:3,z:-4}; car.yawRate=.8;
  save.recovery=structuredClone(save);
  const expected={x:2*Math.cos(turn)-4*Math.sin(turn),y:3,z:-4*Math.cos(turn)-2*Math.sin(turn)};
  migrateCanyonSave(route,save);
  expect(car.heading).toBeCloseTo(route.sample(station).heading,6);
  for(const item of [save,save.recovery!]){
    expect(item.vehicle.angularVelocity!.x).toBeCloseTo(expected.x,8);
    expect(item.vehicle.angularVelocity!.y).toBe(expected.y);
    expect(item.vehicle.angularVelocity!.z).toBeCloseTo(expected.z,8);
    expect(item.vehicle.yawRate).toBe(.8);
  }
  const once=structuredClone(save); migrateCanyonSave(route,save);expect(save).toEqual(once);
});


it('preserves trailer articulation but turns world trailer motion for saved traffic and replays',()=>{
  const {route,save,turn,station}=fixture(), p=save.vehicle.position;
  const rig=createVehicleState('traffic-semi',p);rig.heading=save.vehicle.heading;
  const relative=[0,.2,-8,0,0,0,1], velocity=[20,1,3], spin=[.1,.3,-.2], springs=[.01,.02,.03,.04];
  const original=[...relative,...velocity,...spin,...springs];
  rig.trailerPoses=[...original];rig.hitches=[0,.7,.1,.3];
  const actors=save.campaign.worldActors=createWorldActors(1);
  const actor:WorldGroundActor={id:'semi-test',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:station,laneOffsetM:0,direction:1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[]};
  actors.ground=[actor];save.recovery=structuredClone(save);
  const recorded:ReplayVehicle={id:actor.id,carId:rig.definitionId,actorKind:'civilian',model:'semi',...p,heading:rig.heading,speedMps:20,steer:0,wheelAngle:0,damage:0,trailerPoses:[...original],hitches:[...rig.hitches]};
  const replay={canyonVersion:1,frames:[{progressM:station,vehicles:[recorded]}]} as ReplayData;
  const rotate=(v:number[])=>[v[0]!*Math.cos(turn)+v[2]!*Math.sin(turn),v[1]!,v[2]!*Math.cos(turn)-v[0]!*Math.sin(turn)];
  const expected=[...relative,...rotate(velocity),...rotate(spin),...springs];
  migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
  for(const updated of [rig,save.recovery!.campaign.worldActors!.ground[0]!.vehicle,recorded]){
    expect(updated.trailerPoses).toHaveLength(17);
    for(let i=0;i<expected.length;i++)expect(updated.trailerPoses![i]).toBeCloseTo(expected[i]!,7);
    expect(updated.hitches).toEqual([0,.7,.1,.3]);
  }
  const once=structuredClone(replay); migrateCanyonReplay(route,replay);expect(replay).toEqual(once);
});

it('rotates the legacy replay vehicle world velocity along with its visible pose',()=>{
  const {route,save,turn,station}=fixture(), car=save.vehicle;
  const recording:ReplayVehicle={id:'player',carId:car.definitionId,...car.position,heading:car.heading,speedMps:20,steer:0,wheelAngle:0,damage:0,velocity:{x:20,y:1,z:3}};
  const replay={canyonVersion:1,frames:[{progressM:station,vehicles:[recording]}]} as ReplayData;
  const expected={x:20*Math.cos(turn)+3*Math.sin(turn),y:1,z:3*Math.cos(turn)-20*Math.sin(turn)};
  migrateCanyonReplay(route,replay);
  expect(recording.heading).toBeCloseTo(route.sample(station).heading,6);
  expect(recording.velocity!.x).toBeCloseTo(expected.x,8);
  expect(recording.velocity!.y).toBe(1);
  expect(recording.velocity!.z).toBeCloseTo(expected.z,8);
  expect(Math.hypot(recording.velocity!.x,recording.velocity!.y,recording.velocity!.z)).toBeCloseTo(Math.hypot(20,1,3),8);
  const once=structuredClone(replay); migrateCanyonReplay(route,replay);expect(replay).toEqual(once);
});


it('moves the mobile support truck with its car in a legacy save, recovery and replay',()=>{
  const {route,save,turn,station}=fixture(), car=save.vehicle, p={...car.position}, oldHeading=car.heading;
  car.service.truck={gapM:-6,speedMps:18,side:1,lateralM:3,x:p.x+3,y:p.y,z:p.z-6,heading:oldHeading,boom:.2,rotation:{x:0,y:0,z:0,w:1}};
  save.recovery=structuredClone(save);
  const recording:ReplayVehicle={id:'player',carId:car.definitionId,...p,heading:oldHeading,speedMps:18,steer:0,wheelAngle:0,damage:0,presentation:captureVehiclePresentation(car)};
  const replay={canyonVersion:1,frames:[{progressM:station,vehicles:[recording]}]} as ReplayData;
  migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
  const dx=3*Math.cos(turn)-6*Math.sin(turn), dz=-6*Math.cos(turn)-3*Math.sin(turn);
  for(const [vehicle,truck] of [[car.position,car.service.truck],[save.recovery!.vehicle.position,save.recovery!.vehicle.service.truck],[recording,recording.presentation!.service.truck]] as const){
    expect(truck!.x-vehicle.x).toBeCloseTo(dx,7);expect(truck!.z-vehicle.z).toBeCloseTo(dz,7);expect(truck!.y-vehicle.y).toBeCloseTo(0,7);
    expect(truck!.heading).toBeCloseTo(oldHeading+turn,7);
    expect(truck!.rotation!.y).toBeCloseTo(Math.sin(turn/2),7);
    expect(truck!.rotation!.w).toBeCloseTo(Math.cos(turn/2),7);
    expect(truck).toMatchObject({gapM:-6,speedMps:18,side:1,lateralM:3,boom:.2});
  }
});

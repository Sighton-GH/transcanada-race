import { AudioSceneBuilder } from '../src/audio/scene';
import { briefRecord } from '../src/render/replay-vehicle';
import { MODEL_IDS } from '../src/ai/actor-models';
import { encodeReplayFile, decodeReplayFile } from '../src/race/replay-file';
import {clearVerge} from '../src/app/verge-probe';
import {canTurn} from "../src/ai/turnaround";
import { crossSection } from '../src/world/carriageway';
import { measuredSpeed, policeMarker, speedCheckOffset } from '../src/ai/speed-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator } from '../src/ai/physical-agents';
import type { PhysicalAgentContext } from '../src/ai/physical-agents';
import { WorldActorManager, createWorldActors, validateWorldActors } from '../src/ai/world-actors';
import type { WorldGroundActor } from '../src/ai/world-actors';
import { createHelicopter, stepHelicopter, HELICOPTER_LIMITS } from '../src/ai/helicopter';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { ReplayRecorder, sampleReplay, importReplay } from '../src/race/replay';
import { createWeather } from '../src/race/weather';
import { trySpawnTraffic, DEFAULT_TRAFFIC_LANES, DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT, VEHICLES } from '../src/vehicles';
import type { VehicleState } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';
import type { RouteCoordinate } from '../src/world/route';
import { decodeSave, encodeSave } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
// Closed synthetic geometry only. No real Canadian coverage or browser-visual acceptance is claimed.
const flat={positions:new Float32Array([-1000,0,-1000,1000,0,-1000,-1000,0,7000,1000,0,7000]),indices:new Uint32Array([0,2,1,1,2,3])};
const owned:PhysicsWorld[]=[];afterEach(()=>{owned.splice(0).forEach(world=>world.dispose());});
function fixtureRoute():WorldRoute{
 const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin),points:RouteCoordinate[]=[];let chainage=0;
 for(let z=0;z<=6000;z+=20){const geo=frame.toGlobal({x:0,y:0,z});if(points.length)chainage+=geodesicDistance(points.at(-1)!,geo);points.push({...geo,chainage,width:8,sourceId:'synthetic-world-actor-fixture'});}
 return new WorldRoute({schemaVersion:1,id:'synthetic-world-actor-fixture',title:'Closed actor test fixture',fullRouteComplete:false,elevationStatus:'synthetic flat',sourceIds:['fixture'],origin,points});
}
function actorFixture(route:WorldRoute,id:string,model:WorldGroundActor['model'],progressM:number,direction:1|-1=1):WorldGroundActor{
 const carId=MODEL_IDS[model],definition=getVehicleDefinition(carId),sample=route.sample(progressM),offset=direction*1.8;
 const vehicle=createVehicleState(carId,{x:sample.x+offset,y:sample.y+definition.cogHeightM+.12,z:sample.z});vehicle.heading=direction>0?0:Math.PI;vehicle.rotation={x:0,y:Math.sin(vehicle.heading/2),z:0,w:Math.cos(vehicle.heading/2)};
 return{id,kind:model.startsWith('police-')?'police':'civilian',model,vehicle,progressM,direction,lane:direction>0?0:1,laneOffsetM:offset,targetSpeedMps:25,initialTargetSpeedMps:25,active:true,headwayS:1.8,maxAccelerationMps2:2,transportFarPose:false,status:model.startsWith('police-')?'responding':'cruising',bornS:0,emergencyLights:model.startsWith('police-'),lightPhaseS:0,damageRecorded:0,lastImpactS:0,history:[]};
}
async function setup(campaignMode=false,budget=31){
 const route=fixtureRoute(),sample=route.sample(2000),vehicle=createVehicleState('atlas-v16',{x:sample.x+1.8,y:sample.y+.51,z:sample.z});
 const campaign=createCampaign({carId:vehicle.definitionId,vehicleIds:VEHICLES.map(car=>car.id),seed:77,mode:campaignMode?'campaign':'free-drive'});campaign.progressM=2000;campaign.validatedProgressM=2000;campaign.traffic.density=0;
 for(const rival of campaign.rivals)rival.releaseS=100_000;
 const physics=await PhysicsWorld.create(flat,null,vehicle);owned.push(physics);
 const coordinator=new PhysicalAgentCoordinator(physics,route,{maxActors:budget,maxPromotionsPerTick:Math.min(2,budget)});
 const manager=new WorldActorManager(coordinator,route,{terrainHeightAt:()=>0});
 const context:PhysicalAgentContext={playerProgressM:2000,elapsedS:0,routeMetadata:{id:route.id,hash:'fixture',lengthM:route.length,availableLengthM:route.length,complete:false,progressIsContinuous:true,roadSpeedMps:25},environment:{grip:1}};
 return{route,campaign,physics,coordinator,manager,context};
}
function tick(f:Awaited<ReturnType<typeof setup>>){
 const {campaign,context,manager,coordinator,physics}=f;context.playerProgressM=campaign.progressM;context.elapsedS=campaign.elapsedS;
 manager.beforePhysics(campaign,context);coordinator.prepare(campaign.rivals,context);physics.step({throttle:0,brake:1,steer:0});coordinator.finish(campaign.rivals,context);manager.afterPhysics(campaign,context,VEHICLE_FIXED_DT);
 const projection=f.route.project(physics.state.position.x,physics.state.position.z,campaign.progressM,100);
 stepCampaign(campaign,VEHICLE_FIXED_DT,{progressM:projection.chainage,speedMps:physics.state.speedMps,distanceDeltaM:0,onRoad:true,nearbyPursuers:manager.nearbyPursuers,raceIncident:manager.observedRaceIncident},{...context.routeMetadata,physicalRivalIds:coordinator.physicalRivalIds,managedTrafficIds:manager.managedTrafficIds});coordinator.synchronizeFar(campaign.rivals);
}
describe('actual Rapier civilian and fictional pursuit actors',()=>{
 it('reuses the pre-physics player projection but samples the new pose after physics',async()=>{
  const f=await setup();f.context.routeMetadata.trafficLanes=DIVIDED_FREEWAY_LANES;
  const spy=vi.spyOn(f.route,'project');
  try{
   const own=()=>[f.physics.state.position.x,f.physics.state.position.z,f.context.playerProgressM,350];
   const current=own();
   f.manager.beforePhysics(f.campaign,f.context);
   expect(spy.mock.calls.filter(args=>args.every((v,i)=>v===current[i]))).toHaveLength(1);
   f.coordinator.prepare(f.campaign.rivals,f.context);
   f.physics.step({throttle:0,brake:1,steer:0});
   f.coordinator.finish(f.campaign.rivals,f.context);
   spy.mockClear();const next=own();
   f.manager.afterPhysics(f.campaign,f.context,VEHICLE_FIXED_DT);
   expect(spy.mock.calls).toContainEqual(next);
  }finally{spy.mockRestore();}
 });

 it('converts an out-of-view civilian once and advances its real body/resources exactly once per tick',async()=>{
  const f=await setup(),traffic=trySpawnTraffic(f.campaign.traffic,DEFAULT_TRAFFIC_LANES[0]!,2850,{playerProgressM:2000,routeLengthM:f.route.length,availableLengthM:f.route.length})!;
  traffic.speedMps=5;traffic.desiredSpeedMps=20;
  for(let i=0;i<240;i++)tick(f);
  const actor=f.campaign.worldActors!.ground.find(item=>item.id===traffic.id)!;
  expect(actor.vehicle.definitionId).toBe(`traffic-${traffic.kind}`);expect(actor.vehicle.elapsedS).toBeCloseTo(2,8);expect(actor.vehicle.fuelUsedL).toBeGreaterThan(0);
  expect(actor.progressM).toBeGreaterThan(2860);expect(traffic.progressM).toBe(actor.progressM);expect(f.manager.scene.ground.get(actor.id)?.vehicle).toBe(f.coordinator.states.get(actor.id));
  const body=f.coordinator.getPhysicalActor(actor.id)!.body,move=vi.spyOn(body,'setTranslation'),rotate=vi.spyOn(body,'setRotation');
  for(let i=0;i<60;i++)tick(f);expect(move).not.toHaveBeenCalled();expect(rotate).not.toHaveBeenCalled();
 });
 it('drives an oncoming civilian in its actual lane direction',async()=>{
  const f=await setup(),traffic=trySpawnTraffic(f.campaign.traffic,DEFAULT_TRAFFIC_LANES[1]!,2850,{playerProgressM:2000,routeLengthM:f.route.length,availableLengthM:f.route.length})!;traffic.speedMps=10;
  for(let i=0;i<120;i++)tick(f);const actor=f.campaign.worldActors!.ground[0]!;
  expect(actor.direction).toBe(-1);expect(actor.progressM).toBeLessThan(2842);expect(actor.vehicle.position.x).toBeLessThan(0);expect(Math.abs(actor.vehicle.heading)).toBeCloseTo(Math.PI,1);
 });
 it.each([['a car that is overtaking there',-1.8,false],['a car in its own lane',1.8,true]] as const)('an oncoming car does not turn up right in front of %s: %d m, %s',async(_,lateralM,appears)=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);const passing=actorFixture(f.route,'traffic-44','sedan',2830);passing.vehicle.position.x=passing.laneOffsetM=lateralM;passing.laneLimitsM=[lateralM-.1,lateralM+.1];passing.vehicle.speedMps=50;passing.targetSpeedMps=50;f.campaign.worldActors.ground.push(passing);
  for(let i=0;i<12;i++)tick(f);expect(f.coordinator.obstacles.find(o=>o.id==='traffic-44')!.laneOffsetM).toBeCloseTo(lateralM,0);
  const traffic=trySpawnTraffic(f.campaign.traffic,DEFAULT_TRAFFIC_LANES[1]!,2950,{playerProgressM:2000,routeLengthM:f.route.length,availableLengthM:f.route.length})!;traffic.speedMps=20;
  tick(f);expect(f.campaign.worldActors.ground.some(actor=>actor.id===traffic.id)).toBe(appears);
 });
 it('preserves resources, history and continuous world pose through actual near/far/near migration',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);const actor=actorFixture(f.route,'traffic-44','sedan',2050);f.campaign.worldActors.ground.push(actor);
  for(let i=0;i<240;i++)tick(f);expect(f.coordinator.states.has(actor.id)).toBe(true);const before=structuredClone(actor);
  const distant=createVehicleState('atlas-v16',{x:1.8,y:.51,z:0});distant.elapsedS=f.physics.state.elapsedS;f.physics.setVehicle(distant);f.campaign.progressM=0;f.campaign.validatedProgressM=0;
  tick(f);expect(f.coordinator.states.has(actor.id)).toBe(false);expect(f.manager.scene.ground.has(actor.id)).toBe(false);
  expect(actor.vehicle.elapsedS).toBeCloseTo(before.vehicle.elapsedS+VEHICLE_FIXED_DT,8);expect(Math.hypot(actor.vehicle.position.x-before.vehicle.position.x,actor.vehicle.position.z-before.vehicle.position.z)).toBeLessThan(1);
  for(let i=0;i<120;i++)tick(f);const far=structuredClone(actor);
  // Out of sight, the civilian may become a body again only beyond the 700 m view radius.
  const nearby=createVehicleState('atlas-v16',{x:1.8,y:.51,z:actor.vehicle.position.z-800});nearby.elapsedS=f.physics.state.elapsedS;f.physics.setVehicle(nearby);f.campaign.progressM=actor.progressM-800;f.campaign.validatedProgressM=f.campaign.progressM;
  tick(f);expect(f.coordinator.states.has(actor.id)).toBe(true);expect(actor.vehicle.elapsedS).toBeCloseTo(far.vehicle.elapsedS+VEHICLE_FIXED_DT,8);
  expect(actor.vehicle.fuelL).toBeLessThanOrEqual(before.vehicle.fuelL);expect(actor.vehicle.damage).toEqual(far.vehicle.damage);expect(actor.id).toBe(before.id);
  expect(Math.hypot(actor.vehicle.position.x-far.vehicle.position.x,actor.vehicle.position.z-far.vehicle.position.z)).toBeLessThan(1);
 });
 it('restores a saved near civilian with its exact pose, resources and identity and snapshots without advancing it',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);const actor=actorFixture(f.route,'traffic-44','estate',2050);f.campaign.worldActors.ground.push(actor);
  for(let i=0;i<60;i++)tick(f);const before=structuredClone(f.campaign);f.manager.synchronize(f.campaign);expect(f.campaign).toEqual(before);
  const snapshot:GameSnapshot<VehicleState>={schemaVersion:1,releaseId:'actor-fixture',datasetId:f.route.id,routeHash:'fixture',campaign:f.campaign,vehicle:f.physics.state,globalPosition:f.route.frame.toGlobal(f.physics.state.position),settingsRef:'settings:v1'};
  const saved=await decodeSave<VehicleState>(await encodeSave(snapshot));f.manager.reset();f.coordinator.clear(f.campaign.rivals);f.physics.setVehicle(saved.vehicle);f.campaign=saved.campaign;
  f.manager.synchronize(f.campaign);expect(f.campaign.worldActors!.ground[0]!.vehicle).toEqual(before.worldActors!.ground[0]!.vehicle);
  tick(f);expect(f.campaign.worldActors!.ground[0]!.id).toBe('traffic-44');expect(f.campaign.worldActors!.ground[0]!.vehicle.elapsedS).toBeCloseTo(.5+VEHICLE_FIXED_DT,8);
 });
 it('uses only real nearby stopped police bodies for capture and respects opaque obstacles',async()=>{
  const f=await setup(true);f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.nextDispatchS=1000;f.campaign.pursuit.heat=100;f.campaign.pursuit.requestedGroundUnits=1;
  const police=actorFixture(f.route,'police-44','police-sedan',1992);f.campaign.worldActors.ground.push(police);
  f.physics.addBoxObstacle({x:1.8,y:2,z:f.route.sample(1996).z},{x:3,y:2,z:.5});
  for(let i=0;i<240;i++)tick(f);expect(f.manager.scene.ground.has(police.id)).toBe(true);expect(f.manager.nearbyPursuers).toBe(0);expect(f.campaign.pursuit.captureS).toBe(0);
 });
 it('performs a reachable sustained fictional capture without spawning a unit beside the player',async()=>{
  const f=await setup(true);f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.nextDispatchS=1000;f.campaign.pursuit.heat=100;f.campaign.pursuit.requestedGroundUnits=1;
  const police=actorFixture(f.route,'police-44','police-electric',1992);f.campaign.worldActors.ground.push(police);
  let observed=0;for(let i=0;i<1500&&f.campaign.status!=='restart-required';i++){tick(f);observed=Math.max(observed,f.manager.nearbyPursuers);}
  expect(observed).toBe(1);expect(f.campaign.pursuit.stage).toBe('caught');expect(f.campaign.status).toBe('restart-required');expect(f.campaign.pursuit.captureS).toBeGreaterThanOrEqual(10);
 });
 it('never equates requests, a distant helicopter or a budget-blocked unit with physical capture presence',async()=>{
  const f=await setup(true,1);f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.nextDispatchS=1000;f.campaign.pursuit.heat=100;f.campaign.pursuit.requestedGroundUnits=6;f.campaign.pursuit.helicopterRequested=true;
  const blocker=actorFixture(f.route,'traffic-44','sedan',2008),police=actorFixture(f.route,'police-44','police-sedan',2017);f.campaign.worldActors.ground.push(blocker,police);
  for(let i=0;i<240;i++)tick(f);expect(f.coordinator.states.has(police.id)).toBe(false);expect(f.manager.scene.ground.has(police.id)).toBe(false);expect(f.manager.nearbyPursuers).toBe(0);expect(f.campaign.pursuit.captureS).toBe(0);
  expect(f.campaign.worldActors.helicopter).not.toBeNull();expect(f.campaign.worldActors.helicopter!.position.z).not.toBeCloseTo(f.physics.state.position.z);
 });
 it('dispatches stable police identities beyond visibility, bounds the response count and keeps disabled visible vehicles resident',async()=>{
  const f=await setup(true);f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.nextDispatchS=0;f.campaign.pursuit.heat=100;f.campaign.pursuit.requestedGroundUnits=6;
  tick(f);const units=f.campaign.worldActors.ground.filter(actor=>actor.kind==='police');expect(units).toHaveLength(1);
  expect(Math.hypot(units[0]!.vehicle.position.x-f.physics.state.position.x,units[0]!.vehicle.position.z-f.physics.state.position.z)).toBeGreaterThan(800); // Called units join from just beyond the 700 m of view, where the road is loaded.
  for(let i=0;i<120;i++)tick(f);expect(f.campaign.worldActors.ground.filter(actor=>actor.kind==='police')).toHaveLength(1);
  const actor=actorFixture(f.route,'police-disabled','police-sedan',2030);actor.vehicle.destroyed=true;actor.vehicle.damage.structure=1;f.campaign.worldActors.ground.push(actor);tick(f);
  expect(f.campaign.worldActors.ground.some(item=>item.id===actor.id)).toBe(true);expect(actor.status).toBe('disabled');expect(actor.targetSpeedMps).toBe(0);
 });
 it('keeps airborne or different-elevation units out of capture proximity',async()=>{
  const f=await setup(true);f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.nextDispatchS=1000;f.campaign.pursuit.heat=100;f.campaign.pursuit.requestedGroundUnits=1;
  const actor=actorFixture(f.route,'police-bridge','police-electric',1992);actor.vehicle.position.y+=10;f.campaign.worldActors.ground.push(actor);
  f.physics.addBoxObstacle({x:1.8,y:4.98,z:f.route.sample(1992).z},{x:3,y:4.98,z:3});
  for(let i=0;i<240;i++)tick(f);expect(actor.vehicle.position.y-f.physics.state.position.y).toBeGreaterThan(5);expect(f.manager.nearbyPursuers).toBe(0);expect(f.campaign.pursuit.captureS).toBe(0);
 });
 it('retires a falling civilian below collision without re-spawning its traffic proxy',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);
  const traffic=trySpawnTraffic(f.campaign.traffic,DEFAULT_TRAFFIC_LANES[0]!,2050,{playerProgressM:2000,routeLengthM:f.route.length,availableLengthM:f.route.length})!;
  const actor=actorFixture(f.route,traffic.id,traffic.kind,2050);f.campaign.worldActors.ground.push(actor);tick(f);
  const body=f.coordinator.getPhysicalActor(actor.id)!.body;
  const position=body.translation();
  body.setTranslation({...position,y:2},true);body.setLinvel({x:0,y:-2,z:0},true);tick(f);
  expect(f.manager.scene.ground.has(actor.id)).toBe(true);
  body.setTranslation({...position,y:-21},true);body.setLinvel({x:0,y:-20,z:0},true);tick(f);
  expect(f.coordinator.getPhysicalActor(actor.id)).toBeUndefined();
  expect(f.physics.getAgent(actor.id)).toBeUndefined();
  expect(f.manager.replayVehicles().map(vehicle=>vehicle.id)).not.toContain(actor.id);
  expect(f.campaign.worldActors!.ground).toHaveLength(0);
  expect(f.campaign.worldActors!.history.at(-1)).toMatchObject({id:actor.id,kind:'retired'});
  expect(f.campaign.traffic.agents.some(item=>item.id===actor.id)).toBe(false);
  expect(f.campaign.traffic.retired).toBe(1);
  for(let i=0;i<8;i++)tick(f);
  expect(f.physics.agentCount).toBe(0);expect(f.campaign.traffic.retired).toBe(1);
 });
 it('cleans registered bodies after an interrupted fixed tick and rejects a campaign swap without reset',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.ground.push(actorFixture(f.route,'traffic-44','van',2050));
  f.manager.beforePhysics(f.campaign,f.context);f.coordinator.prepare(f.campaign.rivals,f.context);expect(f.physics.agentCount).toBe(1);
  expect(()=>f.manager.synchronize(createCampaign({carId:'atlas-v16',mode:'free-drive'}))).toThrow(/Reset/);
  f.manager.reset();f.coordinator.clear(f.campaign.rivals);expect(f.physics.agentCount).toBe(0);expect(f.manager.scene.ground.size).toBe(0);
 });
 it('measures bounded full-manager simulation at thirty-two actual bodies and verifies complete cleanup',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);
  for(let i=0;i<31;i++){const direction=i%2===0?1:-1,progress=2000+direction*(30+Math.floor(i/2)*35);f.campaign.worldActors.ground.push(actorFixture(f.route,`traffic-bench-${i}`,'sedan',progress,direction));}
  for(let i=0;i<240;i++)tick(f);expect(f.physics.agentCount).toBe(31);
  const samples:number[]=[];for(let i=0;i<600;i++){const start=performance.now();tick(f);samples.push(performance.now()-start);}
  samples.sort((a,b)=>a-b);validateWorldActors(f.campaign.worldActors);expect(f.manager.scene.ground.size).toBe(31);
  if(process.env.TCR_WRITE_WORLD_ACTOR_BENCHMARK==='1'){
    const hash=createHash('sha256');for(const path of ['src/ai/world-actors.ts','src/ai/helicopter.ts','src/ai/physical-agents.ts','src/ai/traffic.ts','src/app/physics-world.ts','src/vehicles/npc-definitions.ts','src/vehicles/dynamics.ts'])hash.update(path).update(readFileSync(path));
    writeFileSync('evidence/world-actors-benchmark.json',JSON.stringify({schemaVersion:1,createdAt:new Date().toISOString(),baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sourceSha256:hash.digest('hex'),environment:{node:process.version,cpu:cpus()[0]?.model,platform:process.platform,arch:process.arch},scope:'Actual Rapier plus world actor navigation/lifecycle, 32 bodies on synthetic flat geometry, no renderer/browser/GPU.',verdict:'Development CPU measurement only; G16 browser and real-route performance remain open.',bodies:32,ticks:600,simulatedSeconds:5,medianStepMs:samples[300],p95StepMs:samples[570],p99StepMs:samples[594],maxStepMs:samples[599]},null,2)+'\n');
  }
  f.manager.reset();f.coordinator.clear(f.campaign.rivals);expect(f.physics.agentCount).toBe(0);expect(f.manager.scene.ground.size).toBe(0);
 });
 it('rejects malformed saved identities, vehicle-model substitutions and aircraft motion',()=>{
  const route=fixtureRoute(),state=createWorldActors(77);state.ground.push(actorFixture(route,'traffic-44','van',1500));validateWorldActors(state);
  const wrong=structuredClone(state);wrong.ground[0]!.vehicle.definitionId='atlas-v16';expect(()=>validateWorldActors(wrong)).toThrow(/ground vehicle/);
  const duplicate=structuredClone(state);duplicate.ground.push(structuredClone(duplicate.ground[0]!));expect(()=>validateWorldActors(duplicate)).toThrow(/identity/);
  state.helicopter=createHelicopter('helicopter-1',{x:0,y:60,z:0});state.helicopter.velocity.x=100;expect(()=>validateWorldActors(state)).toThrow(/aircraft/);
 });
});
describe('continuous aircraft and complete actor replay state',()=>{
 it('uses bounded continuous flight, finite fuel and blocked line of sight, without a position jump',()=>{
  const aircraft=createHelicopter('helicopter-1',{x:0,y:70,z:0}),environment={playerPosition:{x:0,y:0,z:2000},playerVelocity:{x:0,y:0,z:0},requested:true,terrainHeightAt:()=>0,lineOfSight:()=>false};
  for(let i=0;i<600;i++){const before=structuredClone(aircraft);stepHelicopter(aircraft,.1,environment);expect(Math.hypot(aircraft.position.x-before.position.x,aircraft.position.z-before.position.z)).toBeLessThanOrEqual(HELICOPTER_LIMITS.speedMps*.1+.001);expect(Math.hypot(aircraft.velocity.x-before.velocity.x,aircraft.velocity.z-before.velocity.z)).toBeLessThanOrEqual(HELICOPTER_LIMITS.accelerationMps2*.1+.001);}
  expect(aircraft.position.z).toBeGreaterThan(1000);expect(aircraft.fuelL).toBeLessThan(320);expect(aircraft.searchlight).toBe(false);expect(aircraft.lineOfSight).toBe(false);
  stepHelicopter(aircraft,.1,{...environment,requested:false});expect(aircraft.phase).toBe('departing');
 });
 it('holds safely at missing terrain coverage instead of climbing indefinitely or fabricating a surface',()=>{
  const aircraft=createHelicopter('helicopter-1',{x:0,y:70,z:0});for(let i=0;i<300;i++)stepHelicopter(aircraft,.1,{playerPosition:{x:0,y:0,z:1000},playerVelocity:{x:0,y:0,z:0},requested:true,terrainHeightAt:()=>undefined,lineOfSight:()=>true});
  expect(aircraft.position).toEqual({x:0,y:70,z:0});expect(aircraft.lineOfSight).toBe(false);
 });
 it('records detached real ground and aircraft poses, validates metadata and scrubs rotor motion independently',async()=>{
  const f=await setup();f.campaign.worldActors=createWorldActors(77);f.campaign.worldActors.ground.push(actorFixture(f.route,'traffic-44','sedan',2050));tick(f);
  const aircraft=createHelicopter('helicopter-1',{x:0,y:70,z:2050});f.campaign.worldActors.helicopter=aircraft;f.manager.scene.helicopter=aircraft;
  const recorder=new ReplayRecorder(f.route.id,'fixture');const before=structuredClone(f.campaign);
  recorder.record({timeS:0,worldUtcMs:0,progressM:2000,vehicles:f.manager.replayVehicles(),aircraft:f.manager.replayAircraft(),weather:createWeather(1,'summer'),events:[]});
  aircraft.position.z+=10;aircraft.rotorAngleRad=3.6;recorder.record({timeS:.1,worldUtcMs:100,progressM:2000,vehicles:f.manager.replayVehicles(),aircraft:f.manager.replayAircraft(),weather:createWeather(1,'summer'),events:[]});
  const data=importReplay(recorder.export(),f.route.id,'fixture'),sample=sampleReplay(data,.05)!;
  expect(sample.vehicles[0]!.actorKind).toBe('civilian');expect(sample.aircraft?.[0]!.position.z).toBe(2055);expect(sample.aircraft?.[0]!.rotorAngleRad).toBeCloseTo(1.8);
  sample.vehicles[0]!.x=1_000_000;expect(f.campaign.worldActors.ground[0]!.vehicle.position.x).toBe(before.worldActors!.ground[0]!.vehicle.position.x);
  const malformed=JSON.parse(recorder.export());malformed.frames[0].aircraft[0].velocity.x=900;expect(()=>importReplay(JSON.stringify(malformed),f.route.id,'fixture')).toThrow(/aircraft bounds/);
 });
});

it.each([150,250,350,430])('a patrol remembers seeing a %i km/h pass through its reaction delay',async kmh=>{
 const f=await setup(true);
 f.campaign.worldActors=createWorldActors(77);
 const unit=actorFixture(f.route,'police-101','police-sedan',2050,-1);
 unit.status='patrolling';f.campaign.worldActors.ground.push(unit);
 f.physics.state.speedMps=kmh/3.6;f.physics.setVehicle(f.physics.state);
 for(let i=0;i<240&&!unit.chase;i++)tick(f);
 expect(unit.chase?.reason).toBe('speeding');
 expect(unit.emergencyLights).toBe(true);
 validateWorldActors(structuredClone(f.campaign.worldActors));
});

it.each([5,10,20])('keeps %i responding units through promotion and a serialized round trip',async count=>{
 const f=await setup(true),state=createWorldActors(77);
 f.campaign.worldActors=state;state.nextDispatchS=1000;
 f.campaign.pursuit.heat=55;f.campaign.pursuit.requestedGroundUnits=count;
 for(let i=0;i<count;i++)state.ground.push(actorFixture(f.route,'police-'+(i+1),'police-sedan',1960-20*i));
 state.serial=count;
 for(let i=0;i<30;i++)tick(f);
 const start=performance.now();
 for(let i=0;i<120;i++)tick(f);
 if(process.env.PATROL_REPORT)writeFileSync(process.env.PATROL_REPORT+'-'+count,String((performance.now()-start)/120));
 const loaded=JSON.parse(JSON.stringify(state));validateWorldActors(loaded);
 expect(loaded.ground.filter(a=>a.status==='responding')).toHaveLength(count);
 expect(f.physics.agentCount).toBe(count);
 expect(f.physics.impactCount).toBe(0);
});

describe('roadside speed checks',()=>{
 it.each([89,90,91,150,250,350,430])('checks a %i km/h pass in the crossing step only',async kmh=>{
  const f=await setup(true),state=createWorldActors(77);
  f.campaign.worldActors=state;state.nextDispatchS=1000;
  const unit=actorFixture(f.route,'police-9','police-sedan',2000+kmh/3.6*VEHICLE_FIXED_DT*1.42);
  unit.status='patrolling';unit.emergencyLights=false;unit.parked=true;
  unit.vehicle.position.x=unit.laneOffsetM=speedCheckOffset(f.route,unit.progressM,getVehicleDefinition(unit.model).widthM)!;
  expect(unit.laneOffsetM).toBeGreaterThan(4);
  state.ground.push(unit);
  f.physics.state.speedMps=kmh/3.6;f.physics.setVehicle(f.physics.state);
  tick(f);
  expect(f.manager.scene.ground.has(unit.id)).toBe(true);
  expect(f.manager.policeView(f.campaign).patrols).toEqual([]);
  expect(policeMarker(unit)).toBe(false);
  expect(unit.noticed).toBeUndefined();
  expect(f.manager.speedNotice).toBeNull();
  tick(f);
  expect(f.campaign.progressM).toBeGreaterThan(unit.progressM);
  expect(unit.emergencyLights).toBe(kmh>90);
  expect(policeMarker(unit)).toBe(kmh>90);
  if(kmh>90){
   expect(unit.chase?.reason).toBe('speeding');
   expect(f.manager.speedNotice).toMatch(/Speeding · \d+ km\/h · Limit 90 km\/h/);
   expect(f.manager.policeView(f.campaign).units).toHaveLength(1);
  }else{
   expect(f.manager.speedNotice).toBeNull();
   expect(unit.parked).toBe(true);
  }
  const start=unit.progressM;
  for(let i=0;i<120;i++)tick(f);
  expect(f.manager.speedNotice).toBeNull();
  if(kmh>90)expect(unit.progressM).toBeGreaterThan(start+.1);
  else expect(unit.status).toBe('patrolling');
 });
 it('interpolates speed across the line, including an exact step boundary once',()=>{
  expect(measuredSpeed(-1,3,30,10,25)).toBeUndefined();
  expect(measuredSpeed(-1,3,32,12,25)).toBe(27);
  expect(measuredSpeed(-1,0,28,29,25)).toBe(29);
  expect(measuredSpeed(0,1,28,29,25)).toBeUndefined();
  expect(measuredSpeed(1,-1,100,100,25)).toBeUndefined();
 });
});

it('varies the next check by seed and parks outside the lane only where pavement is wide enough',async()=>{
 const f=await setup(true);
 const spawn=(seed:number)=>{
  f.manager.reset();f.coordinator.clear(f.campaign.rivals);
  const state=f.campaign.worldActors=createWorldActors(seed);
  state.nextDispatchS=0;state.patrolDueM=0;
  tick(f);
  const actor=state.ground[0]!;
  if(actor.parked){
   const road=crossSection(f.route.sample(actor.progressM).width),half=getVehicleDefinition(actor.vehicle.definitionId).widthM/2;
   expect(actor.laneOffsetM-half).toBeGreaterThan(road.rightEdgeM);
   expect(actor.laneOffsetM+half).toBeLessThan(road.pavedRightM);
   expect(actor.progressM-f.campaign.progressM).toBeGreaterThan(700);
   expect(actor.vehicle.speedMps).toBe(0);
  }
  return [!!actor.parked,Math.round(state.patrolDueM)];
 };
 const locations=Array.from({length:24},(_,i)=>spawn(i*137));
 expect(locations).toEqual(Array.from({length:24},(_,i)=>spawn(i*137)));
 expect(new Set(locations.filter(([park])=>park).map(([,m])=>m)).size).toBeGreaterThan(1);
 expect(locations.some(([park])=>!park)).toBe(true);
 expect(speedCheckOffset(f.route,3000,3)).toBeUndefined();
 vi.spyOn(f.route,'dividedShare').mockReturnValue(0);
 expect(speedCheckOffset(f.route,3000,1.8)).toBeUndefined();
});

it('keeps a drive savable while a patrol comes the other way on a two-way road',async()=>{
 const f=await setup(true);
 vi.spyOn(f.route,'undividedAt').mockReturnValue(true);
 vi.spyOn(f.route,'twoWayAt').mockReturnValue(true);vi.spyOn(f.route,'dividedShare').mockReturnValue(0);
 const state=f.campaign.worldActors=createWorldActors(77),patrol=actorFixture(f.route,'police-1','police-sedan',2300,-1);
 state.nextDispatchS=1000;patrol.status='patrolling';patrol.laneLimitsM=[-3,-1];state.ground.push(patrol);
 tick(f);
 expect(patrol).toMatchObject({status:'patrolling',direction:-1});
 expect(patrol).not.toHaveProperty('laneLimitsM');
 const snapshot:GameSnapshot<VehicleState>={schemaVersion:1,releaseId:'actor-fixture',datasetId:f.route.id,routeHash:'fixture',campaign:f.campaign,vehicle:f.physics.state,globalPosition:f.route.frame.toGlobal(f.physics.state.position),settingsRef:'settings:v1'};
 await expect(encodeSave(snapshot)).resolves.toEqual(expect.any(String));
});

it('turns a real oncoming sedan on open two-way pavement before pursuing',async()=>{
 const f=await setup(true);
 vi.spyOn(f.route,'undividedAt').mockReturnValue(true);
 vi.spyOn(f.route,'twoWayAt').mockReturnValue(true);
 const state=f.campaign.worldActors=createWorldActors(77);
 state.nextDispatchS=1000;
 const a=actorFixture(f.route,'police-1','police-sedan',1970,-1);
 a.vehicle.speedMps=16;state.ground.push(a);
 f.campaign.pursuit.heat=30;f.campaign.pursuit.requestedGroundUnits=1;
 let greatest=0,reversed=false;
 for(let i=0;i<1700;i++){
  tick(f);
  greatest=Math.max(greatest,Math.abs(a.vehicle.position.x));
  reversed||=a.vehicle.speedMps< -1;
 }
 expect(a.direction).toBe(1);
 expect(greatest).toBeLessThan(2.4);expect(reversed).toBe(true);
 expect(a.vehicle.speedMps).toBeGreaterThan(2);
});

it('rejects turns through a median, approaching traffic or a deck',()=>{
 const route=fixtureRoute();
 expect(canTurn(route,2000,'unit',[])).toBe(false);
 vi.spyOn(route,'undividedAt').mockReturnValue(true);
 expect(canTurn(route,2000,'unit',[])).toBe(true);
 expect(canTurn(route,2000,'unit',[{id:'car',direction:1,progressM:1700,speedMps:30,lengthM:5,widthM:2,laneOffsetM:1.8}])).toBe(false);
 vi.spyOn(route,'sample').mockReturnValue({...route.sample(2000),structure:'bridge'});
 expect(canTurn(route,2000,'unit',[])).toBe(false);
});

it('probes actual verge support, water, narrow trunks and installed blockers',async()=>{
 const {route,physics}=await setup(),p=route.sample(2050);
 const clear=()=>clearVerge(physics,route,-10,2050,9,1.5);
 expect(clear()).toBe(true);
 expect(clearVerge(physics,route,0,2050,9,1.5)).toBe(false);
 expect(clearVerge(physics,route,-10,2050,999,1.5)).toBe(false);
 physics.trees.addTile('post',[{x:p.x+9,y:p.y,z:p.z,radiusM:.06,heightM:2,speciesIndex:0}]);
 expect(clear()).toBe(false);
 physics.trees.removeTile('post');
 expect(clear()).toBe(true);
 physics.addFixture({x:p.x+9,y:.8,z:p.z},{x:.05,y:.8,z:.05},0);
 physics.step({throttle:0,brake:1,steer:0});
 expect(clear()).toBe(false);
});

it.each([['relaxed',false],['balanced',true],['relentless',true]] as const)('uses the posted limit at the check and the %s margin in fog',async(level,expected)=>{
 const f=await setup(true),state=createWorldActors(77);
 f.campaign.worldActors=state;state.nextDispatchS=1000;
 f.campaign.pursuit.difficulty=level;f.campaign.weather.fog=1;
 f.context.routeMetadata.roadSpeedAt=m=>m>=2000.1?100/3.6:25;
 const unit=actorFixture(f.route,'police-99','police-sedan',2000.3);
 unit.status='patrolling';unit.emergencyLights=false;unit.parked=true;
 unit.vehicle.position.x=unit.laneOffsetM=speedCheckOffset(f.route,unit.progressM,getVehicleDefinition(unit.model).widthM)!;
 state.ground.push(unit);
 f.physics.state.speedMps=102/3.6;f.physics.setVehicle(f.physics.state);
 tick(f);tick(f);
 expect(unit.emergencyLights).toBe(expected);
 if(expected)expect(f.manager.speedNotice).toContain('Limit 100 km/h');
});

it('removes existing units when Freeplay police are switched off',async()=>{
 const f=await setup(),state=createWorldActors(77);
 f.campaign.police=true;f.campaign.worldActors=state;
 const unit=actorFixture(f.route,'police-1','police-sedan',2018);
 unit.status='patrolling';state.ground.push(unit);
 tick(f);expect(f.manager.scene.ground.has(unit.id)).toBe(true);
 delete f.campaign.police;tick(f);
 expect(state.ground).toHaveLength(0);
 expect(f.manager.scene.ground.size).toBe(0);
 expect(f.physics.agentCount).toBe(0);
});

it('returns the observer to the car before the check pulls away',async()=>{
 const f=await setup(true),state=createWorldActors(77);
 f.campaign.worldActors=state;state.nextDispatchS=1000;
 const unit=actorFixture(f.route,'police-9','police-sedan',2000.4);
 unit.status='patrolling';unit.emergencyLights=false;unit.parked=true;unit.boardingS=1.8;
 unit.vehicle.position.x=unit.laneOffsetM=speedCheckOffset(f.route,unit.progressM,getVehicleDefinition(unit.model).widthM)!;
 state.ground.push(unit);
 f.physics.state.speedMps=150/3.6;f.physics.setVehicle(f.physics.state);
 for(let i=0;i<120;i++)tick(f);
 expect(unit.status).toBe('responding');expect(unit.boardingS).toBeGreaterThan(0);
 expect(Math.abs(unit.vehicle.speedMps)).toBeLessThan(.1);
 validateWorldActors(structuredClone(state));
 for(let i=0;i<190;i++)tick(f);
 expect(unit.boardingS).toBeUndefined();expect(unit.vehicle.speedMps).toBeGreaterThan(1);
});

it.each([true,false])('a masked 430 km/h night crossing needs a recent clear approach (%s)',async visible=>{
 const f=await setup(true),state=createWorldActors(77);
 f.campaign.worldActors=state;state.nextDispatchS=1000;
 f.campaign.worldUtcMs=Date.UTC(2026,0,15,8);f.campaign.weather.fog=.8;
 const unit=actorFixture(f.route,'police-9','police-sedan',2001.4);
 unit.status='patrolling';unit.emergencyLights=false;unit.parked=true;
 unit.vehicle.position.x=unit.laneOffsetM=speedCheckOffset(f.route,unit.progressM,getVehicleDefinition(unit.model).widthM)!;
 state.ground.push(unit);
 f.physics.state.speedMps=430/3.6;f.physics.setVehicle(f.physics.state);
 // Control only the visibility ray. Motion, promotion and crossing are physical.
 const sight=vi.spyOn(f.manager as unknown as {hasLineOfSight():boolean},'hasLineOfSight').mockReturnValue(visible);
 tick(f);expect(unit.parked).toBe(true);
 sight.mockReturnValue(false);tick(f);sight.mockRestore();
 expect(f.campaign.progressM).toBeGreaterThan(unit.progressM);
 expect(unit.emergencyLights).toBe(visible);
});

it('records a quiet stopped response crew independently from its flashing lights, with legacy replay sound fallback',async()=>{
 const f=await setup();f.campaign.worldActors=createWorldActors(77);
 const wreck=actorFixture(f.route,'traffic-crew-wreck','sedan',2060);
 wreck.incident={time:0,station:2060,sent:15,next:1000};
 wreck.vehicle.damage.structure=.5;
 const parked=actorFixture(f.route,'aid-quiet','aid-ambulance',2040);
 parked.crew={job:wreck.id,slot:1,time:0,station:2060};parked.emergencyLights=true;
 const moving=actorFixture(f.route,'aid-moving','aid-fire',1970);
 moving.crew={job:wreck.id,slot:2,time:0,station:2060};moving.emergencyLights=true;moving.vehicle.speedMps=15;
 f.campaign.worldActors.ground.push(parked,moving,wreck);
 for(let i=0;i<4;i++)tick(f);
 // Both actual response bodies have been promoted; no mocked actor manager or audio scene.
 const physical=f.coordinator.states;
 expect(physical.has(parked.id)).toBe(true);expect(physical.has(moving.id)).toBe(true);
 expect(Math.abs(physical.get(parked.id)!.speedMps)).toBeLessThan(2);
 expect(Math.abs(physical.get(moving.id)!.speedMps)).toBeGreaterThan(2);
 expect(parked.emergencyLights).toBe(true);expect(moving.emergencyLights).toBe(true);
 const listener={position:{...f.physics.state.position},velocity:{x:0,y:0,z:0},heading:0,cockpit:false};
 const audio=new AudioSceneBuilder(f.physics);
 const siren=(scene:ReturnType<AudioSceneBuilder['live']>,id:string)=>scene.sources.find(s=>s.id===id)?.siren;
 const actual=audio.live(f.campaign.elapsedS,listener,physical,f.manager.scene);
 expect(siren(actual,parked.id)).toBe(false);expect(siren(actual,moving.id)).toBe(true);
 const recorder=new ReplayRecorder(f.route.id,'fixture');
 const vehicles=f.manager.replayVehicles().map(v=>physical.has(v.id)?briefRecord(v,physical.get(v.id)!,!!f.manager.scene.ground.get(v.id)?.crew):v);
 recorder.record({timeS:1,worldUtcMs:1000,progressM:2000,vehicles,weather:createWeather(1,'summer'),events:[]});
 const recorded=recorder.snapshot(),decoded=await decodeReplayFile(await encodeReplayFile(recorded),recorded.datasetId,recorded.routeHash);
 const frame=sampleReplay(decoded,1)!;
 expect(frame.vehicles.find(v=>v.id===parked.id)?.emergencyLights).toBe(true);
 const replay=audio.replay(frame,listener);
 expect.soft(siren(replay,parked.id)).toBe(false);expect(siren(replay,moving.id)).toBe(true);
 const malformed=structuredClone(recorded);Object.assign(malformed.frames[0].vehicles.find(v=>v.id===parked.id)!,{siren:'false'});
 expect.soft(()=>importReplay(JSON.stringify(malformed),recorded.datasetId,recorded.routeHash)).toThrow(/siren/i);
 const old=structuredClone(recorded);for(const vehicle of old.frames[0].vehicles)delete (vehicle as unknown as {siren?:boolean}).siren;
 const legacy=importReplay(JSON.stringify(old),old.datasetId,old.routeHash);
 expect(siren(audio.replay(legacy.frames[0],listener),parked.id)).toBe(true);
});

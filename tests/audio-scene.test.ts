import RAPIER from '@dimforge/rapier3d-compat';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {AudioSceneBuilder} from '../src/audio/scene';
import type {AudioListenerPose} from '../src/audio/spatial';
import type {WorldActorScene,WorldGroundActor} from '../src/ai/world-actors';
import type {ReplayFrame} from '../src/race/replay';
import {createVehicleState} from '../src/vehicles';
import type {VehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
const worlds:RAPIER.World[]=[];
beforeAll(async()=>{await RAPIER.init();});afterEach(()=>{for(const world of worlds.splice(0))world.free();vi.restoreAllMocks();});
const listener:AudioListenerPose={position:{x:0,y:3,z:0},velocity:{x:0,y:0,z:0},heading:0,cockpit:false};
function fixture(count=1){
 const world=new RAPIER.World({x:0,y:0,z:0});worlds.push(world);const body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,3,0));world.createCollider(RAPIER.ColliderDesc.ball(1),body);
 const physical=new Map<string,VehicleState>(),handles=new Map<string,{state:VehicleState;body:RAPIER.RigidBody}>();
 for(let i=0;i<count;i++){const id=`physical-${i}`,state=createVehicleState('police-sedan',{x:i*4,y:3,z:40+i*5}),agentBody=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(state.position.x,state.position.y,state.position.z));world.createCollider(RAPIER.ColliderDesc.ball(1),agentBody);physical.set(id,state);handles.set(id,{state,body:agentBody});}
 const origin={x:0,y:0,z:0},physics={world,body,origin,getAgent:(id:string)=>handles.get(id)},builder=new AudioSceneBuilder(physics),actors:WorldActorScene={ground:new Map([...physical.keys()].map(id=>[id,{kind:'police',emergencyLights:true} as WorldGroundActor])),helicopter:null};world.step();return{world,body,physical,handles,origin,builder,actors};
}
function recorded():ReplayFrame{return{timeS:1,worldUtcMs:1000,progressM:0,pursuitHeat:0,weather:createCampaign({carId:'atlas-v16'}).weather,events:[],vehicles:[{id:'old-recorded-unit',carId:'police-electric',x:0,y:3,z:40,heading:Math.PI,speedMps:25,steer:0,wheelAngle:0,damage:0,actorKind:'police',emergencyLights:true,velocity:{x:0,y:0,z:-25},sound:{rpm:5000,load:.6,gear:1,slip:.3,turbo:0,nitro:false}}]};}
describe('physical scene audio occlusion (actual Rapier, synthetic geometry)',()=>{
 it('ignores the listener/source chassis, traces real blocking surfaces, and never mutates actors',()=>{
  const f=fixture(),before=JSON.stringify([...f.physical]);const first=f.builder.live(0,listener,f.physical,f.actors);expect(first.sources[0]!.occluded).toBe(false);expect(first.sources[0]!.siren).toBe(true);
  f.world.createCollider(RAPIER.ColliderDesc.cuboid(5,10,1).setTranslation(0,3,20));f.world.step();expect(f.builder.live(.2,listener,f.physical,f.actors).sources[0]!.occluded).toBe(true);
  expect(JSON.stringify([...f.physical])).toBe(before);expect(f.builder.live(.3,listener,new Map(),{ground:new Map(),helicopter:null}).sources).toEqual([]);
 });
 it('budgets occlusion to eight rays per120 ms for many physical sources',()=>{
  const f=fixture(16),trace=vi.spyOn(f.world,'castRay');f.builder.live(0,listener,f.physical,f.actors);expect(trace).toHaveBeenCalledTimes(8);
  for(let i=1;i<12;i++)f.builder.live(i*.01,listener,f.physical,f.actors);expect(trace).toHaveBeenCalledTimes(8);
  f.builder.live(.12,listener,f.physical,f.actors);expect(trace).toHaveBeenCalledTimes(16);
 });
 it('replays only recorded sounds and ignores unrelated frozen live dynamic blockers',()=>{
  const f=fixture(),blocker=f.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,3,20));f.world.createCollider(RAPIER.ColliderDesc.cuboid(5,10,1),blocker);f.world.step();
  expect(f.builder.live(0,listener,f.physical,f.actors).sources[0]!.occluded).toBe(true);
  const replay=recorded(),before=JSON.stringify(replay),scene=f.builder.replay(replay,listener);expect(scene.sources.map(source=>source.id)).toEqual(['old-recorded-unit']);expect(scene.sources[0]!.occluded).toBe(false);expect(scene.sources[0]!.rpm).toBe(5000);expect(scene.sources[0]!.electric).toBe(true);
  scene.sources[0]!.position.x=999;expect(JSON.stringify(replay)).toBe(before);
  f.world.createCollider(RAPIER.ColliderDesc.cuboid(5,10,1).setTranslation(0,3,30));f.world.step();replay.timeS=1.2;expect(f.builder.replay(replay,listener).sources[0]!.occluded).toBe(true);
 });
 it('uses local query coordinates after rebasing and resets caches on time discontinuity',()=>{
  const f=fixture();f.world.createCollider(RAPIER.ColliderDesc.cuboid(5,10,1).setTranslation(0,3,20));f.world.step();expect(f.builder.live(2,listener,f.physical,f.actors).sources[0]!.occluded).toBe(true);
  const delta={x:5000,y:200,z:-4000};f.origin.x=delta.x;f.origin.y=delta.y;f.origin.z=delta.z;
  f.world.forEachRigidBody(body=>{const p=body.translation();body.setTranslation({x:p.x-delta.x,y:p.y-delta.y,z:p.z-delta.z},true);});f.world.forEachCollider(collider=>{if(!collider.parent()){const p=collider.translation();collider.setTranslation({x:p.x-delta.x,y:p.y-delta.y,z:p.z-delta.z});}});f.world.step();
  const scene=f.builder.live(.1,listener,f.physical,f.actors);expect(scene.cut).toBe(true);expect(scene.sources[0]!.occluded).toBe(true);
 });
});

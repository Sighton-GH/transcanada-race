import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {People} from '../src/render/people';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
import {MODEL_IDS} from '../src/ai/actor-models';
import {assignment} from '../src/ai/crew-motion';
import {createWeather} from '../src/race/weather';
import type {WorldGroundActor} from '../src/ai/world-actors';
import type {WorldRoute} from '../src/world/route';
import {MAX_REPLAY_BYTES,ReplayRecorder,importReplay,sampleReplay,type ReplayVehicle} from '../src/race/replay';
import {encodeReplayFile,decodeReplayFile} from '../src/race/replay-file';
import {MAX_REPLAY_CREW_ACTORS,MAX_REPLAY_CREW_ACTOR_BYTES,MAX_REPLAY_CREW_FRAME_BYTES,freshReplayCrews,rebasePresentedCrew,validReplayCrew,type PresentedCrew,type ReplayCrew} from '../src/race/replay-crew';

const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
function actor(id:string,model:WorldGroundActor['model'],x:number,z:number):WorldGroundActor{
 const vehicle=createVehicleState(MODEL_IDS[model],{x,y:1,z});
 return {id,kind:model.startsWith('police-')?'police':'civilian',model,vehicle,progressM:z,direction:1,lane:0,laneOffsetM:1.8,targetSpeedMps:0,initialTargetSpeedMps:0,active:true,headwayS:1.8,maxAccelerationMps2:2,transportFarPose:false,status:'responding',bornS:0,emergencyLights:true,lightPhaseS:0,damageRecorded:0,lastImpactS:0,history:[]};
}
function base(a:WorldGroundActor):ReplayVehicle{
 const v=a.vehicle;
 return {id:a.id,carId:v.definitionId,...v.position,heading:v.heading,speedMps:0,steer:0,wheelAngle:0,damage:0};
}
function fixture(){
 const engine=new NullEngine(),scene=new Scene(engine),people=new People(scene,{id:'empty'} as WorldRoute);
 const origin={x:0,y:0,z:0},wreck=actor('wreck','sedan',10,45),officer=actor('officer','police-sedan',10,6),medic=actor('medic','aid-ambulance',10,28),fire=actor('fire','aid-fire',10,15);
 wreck.incident={time:0,station:45,sent:15,next:100};
 for(const [a,slot] of [[officer,0],[medic,1],[fire,2]] as const){
  const d=getVehicleDefinition(a.vehicle.definitionId),p=a.vehicle.position;
  a.crew={slot,job:wreck.id,time:0,station:45,route:assignment(wreck.vehicle.position.x-p.x,0,wreck.vehicle.position.z-p.z,a.vehicle.heading,d.widthM,d.lengthM)};
 }
 const ground=new Map([wreck,officer,medic,fire].map(a=>[a.id,a]));
 const cars=[{x:0,y:1,z:0,heading:0,speedMps:0,halfLengthM:2,halfWidthM:1},...[...ground.values()].map(a=>{const d=getVehicleDefinition(a.vehicle.definitionId);return {...a.vehicle.position,heading:a.vehicle.heading,speedMps:0,halfLengthM:d.lengthM/2,halfWidthM:d.widthM/2};})];
 const view={camera:{x:10,y:3,z:24},origin,plan:undefined,sunHeight:1,timeS:0,progressM:0,reducedMotion:false,dt:.05,cars};
 people.responders=ground;
 const draw=(t:number)=>{
  view.timeS=t;for(const a of ground.values()){a.vehicle.crewTime=t;a.vehicle.outside=t>1;}
  people.update(view,1,0,false);
 };
 const capture=()=>{
  const mesh=scene.getMeshByName('walkers');
  if(!(mesh instanceof Mesh))throw new Error('Expected actual walker thin-instance mesh');
  const count=mesh.isEnabled()?mesh.thinInstanceCount:0;
  return {count,matrix:(Reflect.get(people,'matrix') as Float32Array).slice(0,count*16),colour:(Reflect.get(people,'colour') as Float32Array).slice(0,count*4)};
 };
 return {engine,people,ground,view,draw,capture};
}
it('preserves the existing live crews, limbs and equipment draw stream',()=>{
 const f=fixture(),hash=createHash('sha256');
 try{
  for(let i=0;i<=1000;i++){
   f.draw(i*.05);
   if(i%2===0){const c=f.capture();hash.update(new Uint8Array(c.matrix.buffer));hash.update(new Uint8Array(c.colour.buffer));}
  }
  const result=hash.digest('hex');
  expect(result).toBe('e611108061178849b5331714bfc6d2c4df5e198e9edb9cf8c93f952c83468fc7');
 }finally{f.engine.dispose();}
});
it('replays actual crew bodies, stretcher, flares and fire hose through export, rebase and backwards seeks',async()=>{
 const f=fixture(),recorder=new ReplayRecorder('fixture','hash'),shown=new Map<number,ReturnType<typeof f.capture>>(),equipment=new Set<string>(),equipmentTimes=new Map<string,number>();
 try{
  for(let i=0;i<=1000;i++){
   f.draw(i*.05);
   if(i%2!==0)continue;
   const t=i*.05,cues=f.people.recordedCrews(),vehicles=[...f.ground.values()].map(a=>({...base(a),...(cues.has(a.id)?{crewVisual:cues.get(a.id)!.cue}:{})}));
   for(const {cue} of cues.values())for(const key of ['lead','mate','bed','flares','hose'] as const)if(cue[key]){equipment.add(key);if(!equipmentTimes.has(key)){equipmentTimes.set(key,t);shown.set(t,f.capture());}}
   expect(recorder.record({timeS:t,worldUtcMs:1000*t,progressM:0,vehicles,weather:createWeather(1,'summer'),events:[]})).toBe(true);
   if(i%20===0)shown.set(t,f.capture());
  }
  expect(equipment).toEqual(new Set(['lead','mate','bed','flares','hose']));
  const original=recorder.snapshot(),replay=await decodeReplayFile(await encodeReplayFile(original),'fixture','hash');
  const saved=structuredClone(replay);
  // Live responder map remains available but must never be used to render a replay.
  const times=[10,20,30,40,50,...equipmentTimes.values(),20,0,30],max={matrix:0,colour:0};
  for(const t of times){
   const frame=sampleReplay(replay,t)!,expected=shown.get(t)!;
   const shift=t===30?{x:3,y:2,z:-4}:{x:0,y:0,z:0};
   f.people.update({...f.view,timeS:t,origin:shift,camera:{x:f.view.camera.x-shift.x,y:f.view.camera.y-shift.y,z:f.view.camera.z-shift.z}},1,0,false,frame.vehicles);
   const actual=f.capture();
   expect.soft(actual.count).toBe(expected.count);
   expect(f.people.recordedCrews().size).toBe(0);
   // Local-space replay after a floating-origin change must match the actual
   // captured picture within the centimetre-quantized pose tolerances.
   for(let j=0;j<actual.matrix.length&&j<expected.matrix.length;j++){
    const offset=j%16===12?shift.x:j%16===13?shift.y:j%16===14?shift.z:0;
    max.matrix=Math.max(max.matrix,Math.abs(actual.matrix[j]+offset-expected.matrix[j]));
   }
   for(let j=0;j<actual.colour.length&&j<expected.colour.length;j++)max.colour=Math.max(max.colour,Math.abs(actual.colour[j]-expected.colour[j]));
  }
  console.log('crew matrix fidelity',max,'recorded actual bytes',bytes(replay)-bytes({...replay,frames:replay.frames.map(frame=>({...frame,vehicles:frame.vehicles.map(({crewVisual:_,...v})=>v)}))}));
  expect(max.matrix).toBeLessThan(.045);expect(max.colour).toBe(0);
  expect(replay).toEqual(saved);
  const legacy=structuredClone(replay);for(const frame of legacy.frames)for(const v of frame.vehicles)delete v.crewVisual;
  f.people.update(f.view,1,0,false,sampleReplay(importReplay(JSON.stringify(legacy),'fixture','hash'),20)!.vehicles);
  expect(f.capture().count).toBe(0);
 }finally{f.engine.dispose();}
});
it('accepts only recent presented cues of the same run',()=>{
 const crews=new Map<string,PresentedCrew>([['medic',{base:{position:{x:0,y:0,z:0},heading:0},cue:{role:1,lead:[0,0,0,0,1,0,0,0,0,0]}}]]);
 const frame={runId:'run-a',timeS:10,crews};
 expect(freshReplayCrews(frame,'run-a',10.2)).toBe(crews);
 expect(freshReplayCrews(frame,'run-a',10.25)).toBe(crews);
 expect(freshReplayCrews(frame,'run-a',10.251)).toBeUndefined();
 expect(freshReplayCrews(frame,'run-b',10.2)).toBeUndefined();
 expect(freshReplayCrews(frame,'run-a',9.99)).toBeUndefined();
 expect(freshReplayCrews(undefined,'run-a',10)).toBeUndefined();
});
const worst:ReplayCrew={role:1,lead:[-50000,-50000,-50000,-3142,136,10000000,100,100,100,-100],mate:[-50000,-50000,-50000,-3142,136,10000000,100,100,100,-100],bed:[-50000,-50000,-50000,-3142,100,1]};
const cars=(n:number)=>Array.from({length:n},(_,i):ReplayVehicle=>({id:'crew-'+i,carId:'aid-ambulance',x:0,y:1,z:i,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0,crewVisual:worst}));
const frameOf=(vehicles:ReplayVehicle[],t:number)=>({timeS:t,worldUtcMs:1000*t,progressM:0,vehicles,weather:createWeather(1,'summer'),events:[]});
it('caps worst concurrent crew records without dropping any valid team within the existing replay budget',async()=>{
 expect(validReplayCrew(worst)).toBe(true);
 expect(bytes({crewVisual:worst})).toBeLessThan(MAX_REPLAY_CREW_ACTOR_BYTES);
 expect(MAX_REPLAY_CREW_ACTORS*bytes({crewVisual:worst})).toBeLessThan(MAX_REPLAY_CREW_FRAME_BYTES);
 const recorder=new ReplayRecorder('fixture','hash'),vehicles=cars(MAX_REPLAY_CREW_ACTORS);
 for(let i=0;i<420;i++)expect(recorder.record(frameOf(vehicles,i*.2))).toBe(true);
 const exported=recorder.export(),length=new TextEncoder().encode(exported).byteLength,kept=recorder.snapshot().frames.length;
 expect(length).toBeLessThanOrEqual(MAX_REPLAY_BYTES);expect(kept).toBeLessThan(420);
 const decoded=await decodeReplayFile(await encodeReplayFile(importReplay(exported,'fixture','hash')),'fixture','hash');
 expect(decoded.frames.every(f=>f.vehicles.length===MAX_REPLAY_CREW_ACTORS&&f.vehicles.every(v=>v.crewVisual))).toBe(true);
 console.log('worst crew budget',{length,kept,crewFieldBytes:bytes({crewVisual:worst})});
 expect(()=>recorder.record(frameOf(cars(MAX_REPLAY_CREW_ACTORS+1),100))).toThrow(/crew presentation/);
},15000);
it.each([null,{}, {role:5,lead:worst.lead},{role:0,mate:worst.mate},{role:1,lead:[0,0,0,0,1]}, {role:1,lead:[50001,0,0,0,1,0,0,0,0,0]}, {role:1,lead:[0,0,0,0,1,0,101,0,0,0]}, {role:2,hose:[0,0,0,0,50001,0]}, {role:1,bed:[0,0,0,0,100,2]}, {...worst,extra:'oversized'}].map(crew=>({crew})))('rejects malformed crew presentation $crew',({crew})=>{
 const r=new ReplayRecorder('fixture','hash'),vehicle=cars(1)[0]!;
 r.record(frameOf([vehicle],0));const bad=r.snapshot();
 Object.assign(bad.frames[0]!.vehicles[0]!,{crewVisual:crew});
 expect(()=>importReplay(JSON.stringify(bad),'fixture','hash')).toThrow(/crew presentation/);
});

it('interpolates matching members and equipment through wrapped yaw while keeping discrete identity and appearance',()=>{
 const recorder=new ReplayRecorder('fixture','hash');
 const a:ReplayCrew={role:1,lead:[0,0,0,3140,7,100,20,40,60,-50],bed:[0,0,0,3140,20,0]};
 const b:ReplayCrew={role:1,lead:[100,10,-20,-3140,7,120,40,20,80,50],mate:[0,0,0,0,3,0,0,0,0,0],bed:[20,0,10,-3140,60,1]};
 recorder.record(frameOf([{...cars(1)[0]!,crewVisual:a}],0));
 recorder.record(frameOf([{...cars(1)[0]!,crewVisual:b}],.2));
 const data=importReplay(recorder.export(),'fixture','hash'),middle=sampleReplay(data,.1)!.vehicles[0]!.crewVisual!;
 expect(middle.lead!.slice(0,3)).toEqual([50,5,-10]);
 expect(middle.lead![3]).toBeCloseTo(Math.PI*1000,6);
 expect(middle.lead!.slice(4)).toEqual([7,110,30,30,70,0]);
 expect(middle.bed!.slice(4)).toEqual([40,0]);
 expect(middle.mate).toBeUndefined();
 expect(sampleReplay(data,.2)!.vehicles[0]!.crewVisual).toEqual(b);
 expect(sampleReplay(data,0)!.vehicles[0]!.crewVisual).toEqual(a);
});

it('keeps the exact presented crew world pose as the associated car moves between rendering and sampling',()=>{
 const initial:PresentedCrew={base:{position:{x:20,y:2,z:30},heading:.3},cue:{role:2,lead:[-120,0,350,1100,1,100,10,20,30,-10],hose:[-120,0,350,1100,800,2500]}};
 const newer={position:{x:20.3,y:2.08,z:30.6},heading:.37};
 const detached=structuredClone(initial),next=rebasePresentedCrew(initial,newer)!;
 const world=(b:PresentedCrew['base'],a:readonly number[])=>{
  const c=Math.cos(b.heading),s=Math.sin(b.heading);
  return [b.position.x+c*a[0]/100+s*a[2]/100,b.position.y+a[1]/100,b.position.z-s*a[0]/100+c*a[2]/100,b.heading+a[3]/1000];
 };
 for(const key of ['lead','hose'] as const){
  const expected=world(initial.base,initial.cue[key]!),actual=world(newer,next[key]!);
  expect(Math.hypot(...actual.slice(0,3).map((n,i)=>n-expected[i]))).toBeLessThan(.009);
  expect(actual[3]).toBeCloseTo(expected[3],3);
 }
 expect(next.hose![4]).toBe(initial.cue.hose![4]);
 expect(newer.heading+next.hose![5]/1000).toBeCloseTo(initial.base.heading+initial.cue.hose![5]/1000,3);
 expect(initial).toEqual(detached);
});

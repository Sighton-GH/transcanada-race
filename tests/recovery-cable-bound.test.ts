import { expect,it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { winches } from '../src/render/car-winch';
import { ReplayRecorder, type ReplayFrame, type ReplayVehicle } from '../src/race/replay';
import { encodeReplayFile, decodeReplayFile } from '../src/race/replay-file';
import { createWeather } from '../src/race/weather';
import { recoveryCue } from '../src/race/recovery-visuals';
import { createVehicleState } from '../src/vehicles/state';
import { MODEL_IDS } from '../src/ai/actor-models';
import type { WorldGroundActor } from '../src/ai/world-actors';

function vehicle(id:string,x:number):ReplayVehicle{
 return {id,carId:MODEL_IDS.sedan,x,y:1,z:10,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0};
}
const frame=(vehicles:ReplayVehicle[]):ReplayFrame=>({timeS:1,worldUtcMs:1000,progressM:200,weather:createWeather(1,'summer'),events:[],vehicles});
it('decodes historical finite recovery cues but refuses to draw kilometre-long cables',async()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const draw=winches(scene),origin={x:0,y:0,z:0},count=()=>scene.meshes.filter(m=>m.name==='tow-line'&&m.isEnabled()).length;
  const wreck=vehicle('wreck',0),tow=vehicle('tow',1_000_000);
  const old=new ReplayRecorder('fixture','hash');
  // Do not reject earlier recorded finite offsets just because the renderer now has a stricter reach.
  old.record(frame([{...wreck,recovery:{anchorOffset:{x:1_000_000,z:0}}},{...tow,recovery:{hookedTo:'wreck'}}]));
  const snapshot=old.snapshot(),decoded=await decodeReplayFile(await encodeReplayFile(snapshot),snapshot.datasetId,snapshot.routeHash);
  expect(decoded).toEqual(snapshot);
  draw(undefined,origin,decoded.frames[0]);expect(count()).toBe(0);
  draw(undefined,origin,frame([{...wreck,recovery:{anchorOffset:{x:8,z:3}}},{...tow,x:20,recovery:{hookedTo:'wreck'}}]));expect(count()).toBe(2);
 }finally{scene.dispose();engine.dispose();}
});
it('never draws an enormous recovery line if a geometry migration separates its old endpoints',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const draw=winches(scene),origin={x:0,y:0,z:0},count=()=>scene.meshes.filter(m=>m.name==='tow-line'&&m.isEnabled()).length;
  const wreck={...vehicle('wreck',0),recovery:{anchorOffset:{x:6,z:2}}},tow={...vehicle('tow',20),recovery:{hookedTo:'wreck'}};
  draw(undefined,origin,frame([wreck,tow]));expect(count()).toBe(2);
  draw(undefined,origin,frame([{...wreck,recovery:{anchorOffset:{x:1_000_000,z:0}}},{...tow,x:1_000_000}]));expect(count()).toBe(0);
  draw(undefined,origin,frame([wreck,tow]));expect(count()).toBe(2);
 }finally{scene.dispose();engine.dispose();}
});
it('omits a stale unreachable live cable rather than letting it break recording',()=>{
 const v=createVehicleState(MODEL_IDS.sedan,{x:0,y:1,z:10});
 const wreck={id:'wreck',progressM:200,vehicle:v,incident:{time:0,station:200,sent:1,next:100,anchor:{x:1_000_000,y:1,z:10}}} as WorldGroundActor;
 const tow={id:'tow',progressM:200,vehicle:createVehicleState(MODEL_IDS['aid-tow'],{x:1_000_000,y:1,z:10}),crew:{slot:3,time:0,job:'wreck',station:200,hooked:true}} as WorldGroundActor;
 const ground=new Map([['wreck',wreck],['tow',tow]]);
 expect(recoveryCue(wreck,ground)).toBeUndefined();expect(recoveryCue(tow,ground)).toBeUndefined();
 wreck.incident!.anchor={x:10,y:1,z:10};tow.vehicle.position.x=20;
 expect(recoveryCue(wreck,ground)).toEqual({anchorOffset:{x:10,z:0}});expect(recoveryCue(tow,ground)).toEqual({hookedTo:'wreck'});
});

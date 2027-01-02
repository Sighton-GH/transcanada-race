import { expect,it,vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { recoveryCue } from '../src/race/recovery-visuals';
import { winches } from '../src/render/car-winch';
import { createVehicleState } from '../src/vehicles/state';
import { MODEL_IDS } from '../src/ai/actor-models';
import type { WorldGroundActor,WorldActorScene } from '../src/ai/world-actors';
import { ReplayRecorder,sampleReplay,type ReplayVehicle } from '../src/race/replay';
import { createWeather } from '../src/race/weather';
import { encodeReplayFile,decodeReplayFile } from '../src/race/replay-file';

function actor(id:string,model:WorldGroundActor['model'],x:number,z:number,progressM:number):WorldGroundActor{
 const vehicle=createVehicleState(MODEL_IDS[model],{x,y:1,z});
 return {id,kind:model.startsWith('police-')?'police':'civilian',model,vehicle,progressM,direction:1,lane:0,laneOffsetM:1.8,targetSpeedMps:0,initialTargetSpeedMps:0,active:true,headwayS:1.8,maxAccelerationMps2:2,transportFarPose:false,status:model.startsWith('police-')?'responding':'cruising',bornS:0,emergencyLights:model.startsWith('police-'),lightPhaseS:0,damageRecorded:0,lastImpactS:0,history:[]};
}
it('draws the same cone row, anchored and hooked cables and work screen from recorded equipment through seeks and rebases',async()=>{
 const engine=new NullEngine(),scene=new Scene(engine);vi.spyOn(engine,'getDeltaTime').mockReturnValue(16);
 try{
  const wreck=actor('wreck','sedan',70003,80013,213),screenWreck=actor('screen-wreck','sedan',70008,80062,262),towWreck=actor('tow-wreck','sedan',70004,80030,230),officer=actor('officer','police-sedan',70005,80000,200),tow=actor('tow','aid-tow',70004,80025,225);
  wreck.incident={time:0,station:213,sent:15,next:100,anchor:{x:70015,y:1,z:80016},recovery:{best:-1,stalled:17,effort:20,work:0}};
  screenWreck.incident={time:0,station:262,sent:15,next:100,recovery:{best:-1,stalled:18,effort:20,work:1.5}};
  towWreck.incident={time:0,station:230,sent:15,next:100};
  officer.crew={slot:0,job:wreck.id,time:0,station:213};tow.crew={slot:3,job:towWreck.id,time:0,station:230,hooked:true};
  const ground=new Map([wreck,screenWreck,towWreck,officer,tow].map(a=>[a.id,a])),actors:WorldActorScene={ground,helicopter:null};
  expect(recoveryCue(officer,ground)).toEqual({cones:true});expect(recoveryCue(tow,ground)).toEqual({hookedTo:'tow-wreck'});
  expect(recoveryCue(wreck,ground)).toEqual({anchorOffset:{x:12,z:3}});expect(recoveryCue(screenWreck,ground)).toEqual({screenFraction:.5});
  const draw=winches(scene),origin={x:70000,y:0,z:80000};
  const state=()=>['incident cone','portable work screen','tow-line'].map(name=>scene.meshes.filter(m=>m.name===name&&m.isEnabled()).map(m=>({p:m.position.asArray(),r:m.rotation.asArray(),s:m.scaling.asArray()})));
  draw(actors,origin);const live=state();expect(live.map(a=>a.length)).toEqual([4,1,2]);
  const vehicles=():ReplayVehicle[]=>[...ground.values()].map(a=>{const v=a.vehicle,cue=recoveryCue(a,ground);return{id:a.id,carId:v.definitionId,x:v.position.x,y:v.position.y,z:v.position.z,heading:v.heading,speedMps:v.speedMps,steer:0,wheelAngle:0,damage:0,...(cue?{recovery:cue}:{})};});
  const recorder=new ReplayRecorder('fixture','hash');
  const record=(t:number)=>recorder.record({timeS:t,worldUtcMs:1000*t,progressM:200,vehicles:vehicles(),weather:createWeather(1,'summer'),events:[]});
  record(1);
  screenWreck.incident.recovery!.work=3;record(1.2);
  delete wreck.incident;delete screenWreck.incident;delete tow.crew;officer.emergencyLights=false;record(1.4);
  // Work screen still fades when playing live. Cables and cones are immediately gone.
  draw(actors,origin);const after=state();expect(after.map(a=>a.length)).toEqual([0,1,0]);expect(after[1][0].s[1]).toBeLessThan(live[1][0].s[1]);
  const snapshot=recorder.snapshot(),data=await decodeReplayFile(await encodeReplayFile(snapshot),snapshot.datasetId,snapshot.routeHash);
  const replay=(t:number,o=origin)=>{draw(undefined,o,sampleReplay(data,t)!);return state();};
  expect(replay(1)).toEqual(live);
  expect(replay(1.1)[1][0].s[1]).toBeCloseTo(live[1][0].s[1]*1.5,5);
  expect(replay(1.4).map(a=>a.length)).toEqual([0,0,0]);
  expect(replay(1)).toEqual(live);
  const shifted=replay(1,{x:origin.x+5,y:origin.y-2,z:origin.z+8});
  live.forEach((group,i)=>group.forEach((mesh,j)=>{[mesh.p[0]-5,mesh.p[1]+2,mesh.p[2]-8].forEach((value,k)=>expect(shifted[i][j].p[k]).toBeCloseTo(value,9));expect(shifted[i][j].r).toEqual(mesh.r);expect(shifted[i][j].s).toEqual(mesh.s);}));
  // A geometry revision rotates and translates the recorded vehicle, not
  // an independent incident. The cable follows the migrated pose.
  const migrated=structuredClone(data.frames[0]),moved=migrated.vehicles.find(v=>v.id===wreck.id)!;
  moved.x+=10;moved.z-=2;moved.heading+=Math.PI/2;
  draw(undefined,origin,migrated);
  const anchored=state()[2][0];
  expect(anchored.p[0]).toBeCloseTo(moved.x-origin.x+1.5,7);
  expect(anchored.p[2]).toBeCloseTo(moved.z-origin.z-6,7);
  expect(anchored.r[1]).toBeCloseTo(Math.atan2(-3,12),7);
  expect(anchored.s[2]).toBeCloseTo(Math.hypot(3,12),7);
  draw(actors,origin);expect(state().map(a=>a.length)).toEqual([0,0,0]);
  // No phantom cone row or cable when a unit leaves or its target is no longer visible.
  officer.emergencyLights=true;officer.vehicle.speedMps=2;expect(recoveryCue(officer,ground)).toBeUndefined();
  officer.vehicle.speedMps=0;ground.delete(wreck.id);expect(recoveryCue(officer,ground)).toBeUndefined();
 }finally{vi.restoreAllMocks();scene.dispose();engine.dispose();}
});

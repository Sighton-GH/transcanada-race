import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
import {ReplayRecorder,importReplay,sampleReplay,type ReplayVehicle} from '../src/race/replay';
import {briefRecord,replayVehicleState} from '../src/render/replay-vehicle';
import {poseEquipment} from '../src/render/road-vehicles';
import {loadSeconds} from '../src/ai/incident';

it('smoothly opens and closes recorded rescue doors across omitted zero poses',()=>{
 const def=getVehicleDefinition('aid-ambulance'),v=createVehicleState(def);
 const campaign=createCampaign({carId:'atlas-v16',vehicleIds:['atlas-v16'],seed:31}),recorder=new ReplayRecorder('fixture','hash');
 const record=(t:number,door:number,rear:number)=>{
  v.doorAngle=door;v.rearOpen=rear;
  const base:ReplayVehicle={id:'medic',carId:v.definitionId,x:0,y:1,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0};
  expect(recorder.record({timeS:t,worldUtcMs:campaign.worldUtcMs+t*1000,progressM:0,vehicles:[briefRecord(base,v)],weather:campaign.weather,events:[]})).toBe(true);
 };
 record(0,0,0);record(.2,.2,.4);record(.4,0,0);record(.6,0,0);
 const replay=importReplay(recorder.export(),'fixture','hash');
 expect(replay.frames[0]!.vehicles[0]).not.toHaveProperty('doorAngle');
 expect(replay.frames[2]!.vehicles[0]).not.toHaveProperty('rearOpen');
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const left=new TransformNode('exit-door',scene),rear=new TransformNode('rescue-door',scene);
  rear.position.x=-def.widthM/4;
  const compare=(time:number,door:number,back:number)=>{
   const rendered=replayVehicleState(sampleReplay(replay,time)!.vehicles[0]!);
   poseEquipment([left,rear],rendered,def);
   expect.soft(left.rotation.y).toBeCloseTo(door*1.12,7);
   expect.soft(left.scaling.x).toBe(door*1.12>.01?1:.00001);
   expect.soft(rear.rotation.y).toBeCloseTo(back*1.68,7);
  };
  compare(0,0,0);compare(.1,.1,.2);compare(.2,.2,.4);compare(.3,.1,.2);compare(.4,0,0);compare(.5,0,0);compare(.1,.1,.2);
  const still=sampleReplay(replay,.5)!.vehicles[0]!;
  expect(still).not.toHaveProperty('doorAngle');expect(still).not.toHaveProperty('rearOpen');
 }finally{engine.dispose();}
});

it('smoothly begins the real tow bed tilt from the omitted zero loading pose',()=>{
 const def=getVehicleDefinition('aid-tow'),v=createVehicleState(def),campaign=createCampaign({carId:'atlas-v16',vehicleIds:['atlas-v16'],seed:31}),recorder=new ReplayRecorder('fixture','hash');
 const record=(t:number,loading:number|undefined)=>{
  v.loading=loading;
  const base:ReplayVehicle={id:'tow',carId:v.definitionId,x:0,y:1,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0};
  expect(recorder.record({timeS:t,worldUtcMs:campaign.worldUtcMs+t*1000,progressM:0,vehicles:[briefRecord(base,v)],weather:campaign.weather,events:[]})).toBe(true);
 };
 // The production winch progresses by fixed simulation time / loadSeconds.
 const loading=.1/loadSeconds({x:0,z:-8,heading:0,side:1});record(0,0);record(.1,loading);record(.2,loading*2);record(14,1);record(14.1,undefined);record(14.2,undefined);
 const replay=importReplay(recorder.export(),'fixture','hash');
 expect(replay.frames[0]!.vehicles[0]).not.toHaveProperty('loading');
 const stored=replay.frames[1]!.vehicles[0]!.loading!;
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const bed=new TransformNode('tilting-bed',scene),live=new TransformNode('tilting-bed',scene);
  const compare=(time:number,progress:number)=>{
   v.loading=progress;poseEquipment([live],v,def);poseEquipment([bed],replayVehicleState(sampleReplay(replay,time)!.vehicles[0]!),def);
   expect.soft(bed.rotation.x).toBeCloseTo(live.rotation.x,8);expect.soft(bed.position.z).toBeCloseTo(live.position.z,8);
  };
  compare(0,0);compare(.05,stored*.5);compare(.1,stored);compare(14.05,1);compare(14.15,0);compare(.05,stored*.5);
  expect(sampleReplay(replay,14.15)!.vehicles[0]).not.toHaveProperty('loading');
 }finally{engine.dispose();}
});

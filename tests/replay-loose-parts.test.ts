import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {PhysicsWorld} from '../src/app/physics-world';
import {createActorVisual} from '../src/render/actor-visual';
import {createCarVisual} from '../src/render/car';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
import {ReplayRecorder,importReplay,sampleReplay,type ReplayVehicle} from '../src/race/replay';
import {briefRecord,captureVehiclePresentation,replayVehicleState} from '../src/render/replay-vehicle';
import {createCampaign} from '../src/race/campaign';

it('interpolates actual loose wheel poses from Rapier without dragging a repaired or newly detached wheel through the world',async()=>{
 const def=getVehicleDefinition('atlas-v16'),state=createVehicleState(def,{x:0,y:def.cogHeightM,z:0});state.damage.structure=.9;state.damage.wheels.frontLeft=1;state.speedMps=20;
 const flat={positions:new Float32Array([-100,0,-100,100,0,-100,-100,0,100,100,0,100]),indices:new Uint32Array([0,2,1,1,2,3])};
 const physics=await PhysicsWorld.create(null,flat,state),engine=new NullEngine(),scene=new Scene(engine),actorVisual=createActorVisual(scene,def),playerVisual=createCarVisual(scene,def,false),campaign=createCampaign({carId:def.id,vehicleIds:[def.id],seed:42}),recorder=new ReplayRecorder('fixture','hash');
 try{
  physics.body.setLinvel({x:0,y:0,z:20},true);physics.step({throttle:0,brake:0,steer:0});
  const record=(t:number)=>{
   const p=state.position,base:ReplayVehicle={id:'player',carId:def.id,x:p.x,y:p.y,z:p.z,heading:state.heading,speedMps:state.speedMps,steer:0,wheelAngle:0,damage:state.damage.body,rotation:state.rotation};
   expect(recorder.record({timeS:t,worldUtcMs:campaign.worldUtcMs+t*1000,progressM:0,weather:campaign.weather,events:[],vehicles:[{...base,presentation:captureVehiclePresentation(state)},briefRecord({...base,id:'traffic'},state)]})).toBe(true);
  };
  record(0);const a=state.damage.loose!.slice(0,7);expect(Math.hypot(...a.slice(3))).toBeCloseTo(1,4);
  for(let i=0;i<12;i++)physics.step({throttle:0,brake:0,steer:0});record(.1);const b=state.damage.loose!.slice(0,7);
  expect(Math.hypot(...b.slice(3))).toBeCloseTo(1,4);expect(Math.hypot(...b.slice(0,3).map((n,i)=>n-a[i]!))).toBeGreaterThan(.1);
  const data=importReplay(recorder.export(),'fixture','hash'),first=data.frames[0]!.vehicles[0]!.presentation!.damage.loose!,last=data.frames[1]!.vehicles[0]!.presentation!.damage.loose!;
  const expected=new Vector3((first[0]!+last[0]!)/2,(first[1]!+last[1]!)/2,(first[2]!+last[2]!)/2);
  const expectedTurn=Quaternion.Slerp(new Quaternion(first[3],first[4],first[5],first[6]).normalize(),new Quaternion(last[3],last[4],last[5],last[6]).normalize(),.5).normalize();
  const draw=(v:ReplayVehicle)=>{const visual=v.id==='player'?playerVisual:actorVisual;const shown=replayVehicleState(v);visual.root.position.set(shown.position.x,shown.position.y,shown.position.z);const q=shown.rotation!;visual.root.rotationQuaternion=new Quaternion(q.x,q.y,q.z,q.w);visual.update(shown);visual.root.computeWorldMatrix(true);const wheel=visual.wheels.find(w=>w.front&&w.steer.position.x<0)??visual.wheels[0]!;return wheel.steer.computeWorldMatrix(true).getTranslation();};
  for(const recorded of sampleReplay(data,.05)!.vehicles){
   const part=replayVehicleState(recorded).damage.loose!;expect.soft(part.slice(0,3)).toEqual(expected.asArray());
   expect.soft(Vector3.Distance(draw(recorded),expected)).toBeLessThan(.001);
   expect.soft(Math.hypot(...part.slice(3,7))).toBeCloseTo(1,6);
   expect.soft(Math.abs(Quaternion.Dot(new Quaternion(part[3],part[4],part[5],part[6]),expectedTurn))).toBeCloseTo(1,6);
  }
  const sign=structuredClone(data);for(const v of sign.frames[1]!.vehicles){const d=v.presentation?.damage??v.hurt!;for(let i=3;i<7;i++)d.loose![i]=-d.loose![i]!;}
  expect(sampleReplay(sign,.05)!.vehicles[0]!.presentation!.damage.loose!.slice(0,7)).toEqual(sampleReplay(data,.05)!.vehicles[0]!.presentation!.damage.loose!.slice(0,7));
  const repaired=structuredClone(data);for(const v of repaired.frames[1]!.vehicles){const d=v.presentation?.damage??v.hurt!;d.loose!.fill(0,0,7);}
  expect(sampleReplay(repaired,.05)!.vehicles[0]!.presentation!.damage.loose!.slice(0,7)).toEqual(first.slice(0,7));
  const newlyDetached=structuredClone(data);for(const v of newlyDetached.frames[0]!.vehicles){const d=v.presentation?.damage??v.hurt!;d.loose!.fill(0,0,7);}
  expect(sampleReplay(newlyDetached,.05)!.vehicles[0]!.presentation!.damage.loose!.slice(0,7)).toEqual(Array(7).fill(0));
 }finally{actorVisual.dispose();playerVisual.dispose();engine.dispose();physics.dispose();}
});

it('rejects malformed released-parts poses before the renderer or recorder can consume them',()=>{
 const def=getVehicleDefinition('atlas-v16'),state=createVehicleState(def),campaign=createCampaign({carId:def.id,vehicleIds:[def.id],seed:42});state.damage.structure=.9;state.damage.wheels.frontLeft=1;state.damage.loose=Array(42).fill(0);state.damage.loose[6]=1;
 const base:ReplayVehicle={id:'player',carId:def.id,x:0,y:1,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0,presentation:captureVehiclePresentation(state)};
 const frame={timeS:0,worldUtcMs:campaign.worldUtcMs,progressM:0,weather:campaign.weather,events:[],vehicles:[base]};
 const recorder=new ReplayRecorder('fixture','hash');expect(recorder.record(frame)).toBe(true);
 const data=recorder.snapshot();
 for(const [index,value] of [[0,1e100],[1,-1e100],[6,1e100],[3,10]] as const){
  for(const brief of [false,true]){
   const bad=structuredClone(data);const recorded=bad.frames[0]!.vehicles[0]!;
   if(brief){recorded.id='traffic';recorded.hurt=recorded.presentation!.damage;delete recorded.presentation;}
   const damage=recorded.presentation?.damage??recorded.hurt!;damage.loose![index]=value;
   expect.soft(()=>importReplay(JSON.stringify(bad),'fixture','hash')).toThrow(/loose part poses/);
   const fresh=new ReplayRecorder('fixture','hash');expect.soft(()=>fresh.record(bad.frames[0]!)).toThrow(/loose part poses/);expect(fresh.snapshot().frames).toHaveLength(0);
  }
 }
 // Legit physical unit and inactive zero slots, including old recordings, survive.
 expect(importReplay(recorder.export(),'fixture','hash')).toEqual(data);
});

import {expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {createCarVisual} from '../src/render/car';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
import {applyCollision} from '../src/vehicles/damage';
import {absorb} from '../src/vehicles/crumple';
import {ReplayRecorder,importReplay,sampleReplay} from '../src/race/replay';
import {captureVehiclePresentation,replayVehicleState} from '../src/render/replay-vehicle';
import {createCampaign} from '../src/race/campaign';

it('replays the actual airbag inflation and sag continuously between recorded physical clocks',()=>{
 const context=new Proxy({},{get:()=>()=>undefined,set:()=>true});vi.stubGlobal('OffscreenCanvas',class{constructor(readonly width:number,readonly height:number){}getContext(){return context;}});
 const engine=new NullEngine(),scene=new Scene(engine),def=getVehicleDefinition('atlas-v16'),v=createVehicleState(def),clean=structuredClone(v),live=createCarVisual(scene,def,true),replay=createCarVisual(scene,def,true);
 const campaign=createCampaign({carId:def.id,vehicleIds:[def.id],seed:42}),recorder=new ReplayRecorder('fixture','hash');
 try{
  const record=(t:number)=>{v.elapsedS=10+t;expect(recorder.record({timeS:t,worldUtcMs:campaign.worldUtcMs+t*1000,progressM:0,weather:campaign.weather,events:[],vehicles:[{id:'player',carId:def.id,x:0,y:0,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:v.damage.body,presentation:captureVehiclePresentation(v)}]})).toBe(true);};
  record(0);v.elapsedS=10.1;absorb(v,def,'front',8,1/120);applyCollision(v,{deltaVMps:8,side:'front'});expect(v.collapse?.airbagS).toBe(10.1);
  for(const t of [.1,.2,.4,.6,1.2])record(t);
  const data=importReplay(recorder.export(),'fixture','hash');
  const picture=(car:typeof live)=>{const bag=car.root.getChildMeshes(false).find(m=>m.name==='driver-cushion');return bag?.isEnabled()?{scale:bag.scaling.asArray(),y:bag.position.y}:null;};
  const compare=(at:number)=>{
   const simulated=at<.1?structuredClone(clean):structuredClone(v);simulated.elapsedS=10+at;
   live.update(simulated);const expected=picture(live);
   replay.update(replayVehicleState(sampleReplay(data,at)!.vehicles[0]!));const shown=picture(replay);
   if(expected&&shown){for(let i=0;i<3;i++)expect.soft(shown.scale[i]!,`scale ${i} at ${at}`).toBeCloseTo(expected.scale[i]!,7);expect.soft(shown.y,`y at ${at}`).toBeCloseTo(expected.y,7);}else expect.soft(shown).toEqual(expected);
   return expected;
  };
  expect(compare(.075)).toBeNull();expect(compare(.1)?.scale[0]).toBeCloseTo(.0046);expect(compare(.125)?.scale[0]).toBeCloseTo(.2875);compare(.15);compare(.35);compare(.5);compare(.9);compare(.125);expect(compare(0)).toBeNull();
  const changed=structuredClone(data);changed.frames.at(-1)!.vehicles[0]!.presentation!.collapse!.airbagS=11.2;
  expect(sampleReplay(changed,.9)!.vehicles[0]!.presentation!.impactClock).toBe(10.6);
  changed.frames.at(-1)!.vehicles[0]!.presentation!.collapse!.airbagS=10.1;changed.frames.at(-1)!.vehicles[0]!.presentation!.impactClock=0;
  expect(sampleReplay(changed,.9)!.vehicles[0]!.presentation!.impactClock).toBe(10.6);
  delete changed.frames.at(-1)!.vehicles[0]!.presentation!.impactClock;expect(sampleReplay(changed,.9)!.vehicles[0]!.presentation!.impactClock).toBe(10.6);
 }finally{live.dispose();replay.dispose();engine.dispose();vi.unstubAllGlobals();}
});

import { expect, it, vi } from 'vitest';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { collectFilm } from '../src/vehicles/road-film';
import { createCampaign } from '../src/race/campaign';
import { ReplayRecorder, importReplay, sampleReplay, type ReplayVehicle } from '../src/race/replay';
import { recordRoadFilm } from '../src/race/replay-road-film';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { CarFilm, finishes } from '../src/render/look/car-film';
import { briefRecord, captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import type { VehicleState } from '../src/vehicles/types';

function record(vehicle: VehicleState): ReplayVehicle {
  return {id:'traffic-1', carId:vehicle.definitionId, x:0, y:1, z:0, heading:0, speedMps:vehicle.speedMps, steer:0, wheelAngle:0, damage:vehicle.damage.body};
}
function snowy() {
  const v=createVehicleState(VEHICLES[0]!);
  v.temperatureC=90;
  const env={precipitation:{kind:'snow',wetness:1,intensity:1},ambientTemperatureC:-4};
  v.speedMps=15;
  for(let i=0;i<90;i++)collectFilm(v,env,15,1);
  v.speedMps=0;
  for(let i=0;i<90;i++)collectFilm(v,env,0,1);
  expect(v.film!.dirt).toBeGreaterThan(.001);
  expect(v.film!.snow).toBe(1);
  expect(v.film!.bonnet).toBeLessThan(.2);
  return v;
}
function recorder(v:VehicleState) {
  const c=createCampaign({carId:v.definitionId, vehicleIds:VEHICLES.map(v=>v.id), seed:71});
  const r=new ReplayRecorder('fixture','fixture-hash');
  const add=(vehicles:ReplayVehicle[],timeS:number)=>expect(r.record({timeS,worldUtcMs:c.worldUtcMs+1000*timeS,progressM:0,weather:c.weather,events:[],vehicles})).toBe(true);
  return {r,add};
}
it('replays the actual simulated traffic grime, snow and warm bonnet instead of a clean car',()=>{
  const v=snowy(), {r,add}=recorder(v);
  add([briefRecord(record(v),v)],0);
  const replay=importReplay(r.export(),'fixture','fixture-hash');
  const restored=replayVehicleState(sampleReplay(replay,0)!.vehicles[0]!);
  expect(restored.film).toBeDefined();
  expect(restored.film!.dirt).toBeCloseTo(v.film!.dirt,3);
  expect(Math.abs(restored.film!.dirt-v.film!.dirt)).toBeLessThanOrEqual(.0005);
  expect(restored.film!.snow).toBe(v.film!.snow);
  expect(restored.film!.bonnet).toBeCloseTo(v.film!.bonnet,3);
  expect(Math.abs(restored.film!.bonnet-v.film!.bonnet)).toBeLessThanOrEqual(.0005);
});

it('feeds captured player film into the real material uniform, preserves interpolation and steps at washing',()=>{
  const v=snowy(),{r,add}=recorder(v);
  const pose=():ReplayVehicle=>({...record(v),id:'player',presentation:captureVehiclePresentation(v),...recordRoadFilm(v.film)});
  const first=pose();
  add([first],0);
  // Subsequent weather/motion changes the physical coating.
  v.speedMps=30;
  collectFilm(v,{precipitation:{kind:'rain',wetness:1,intensity:1},ambientTemperatureC:5},30,1);
  add([pose()],1);
  v.service.mode='stationary';v.service.phase='transferring';
  collectFilm(v,{precipitation:{kind:'rain',wetness:1,intensity:1},ambientTemperatureC:5},0,1);
  expect(v.film).toBeUndefined();
  // A recently washed actor's compact pose must also drop any stale fallback film.
  expect(briefRecord(first,v)).not.toHaveProperty('film');
  add([pose()],2);
  const replay=importReplay(r.export(),'fixture','fixture-hash'), frames=replay.frames;
  expect(frames[2]!.vehicles[0]).not.toHaveProperty('film');
  expect(recordRoadFilm({dirt:0,snow:0,bonnet:0})).toEqual({});
  const engine=new NullEngine(),scene=new Scene(engine);
  const box=MeshBuilder.CreateBox('body',{},scene),material=new PBRMaterial('paint',scene),plugin=new CarFilm(material);
  const u=new UniformBuffer(engine);
  const uniform=vi.spyOn(u,'updateFloat4').mockImplementation(()=>{});
  try{
    for(const time of [0,0.5,1.5,2,0]){
      const rendered=replayVehicleState(sampleReplay(replay,time)!.vehicles[0]!);
      finishes.set(box,{u:.5,speed:rendered.speedMps,rain:0,time,film:rendered.film});
      uniform.mockClear();
      plugin.hardBindForSubMesh(u,scene,engine,box.subMeshes[0]!);
      const a=frames[0]!.vehicles[0]!.film!,b=frames[1]!.vehicles[0]!.film!;
      const expected=time===0?a:time===.5?a.map((n,i)=>(n+b[i]!)*.5):time<2?b:[0,0,0];
      expect(uniform.mock.calls.filter(call=>call[0]==='filmLayer')).toEqual([['filmLayer',time<2?.5:-1,...expected]]);
    }
  }finally{u.dispose();engine.dispose();}
  const picture=replayVehicleState(sampleReplay(replay,0)!.vehicles[0]!);
  picture.film!.snow=0;
  expect(replayVehicleState(sampleReplay(replay,0)!.vehicles[0]!).film!.snow).toBe(1);
});
it.each([null,{},[0,0],[0,0,0,0],[-.1,0,0],[0,1.01,0],[0,0,'1']].map(film=>({film})))('rejects malformed imported film $film',({film})=>{
  const v=snowy(),{r,add}=recorder(v);
  add([record(v)],0);
  const data=r.snapshot();
  Object.assign(data.frames[0]!.vehicles[0]!,{film});
  expect(()=>importReplay(JSON.stringify(data),'fixture','fixture-hash')).toThrow(/road film/);
});
it('keeps inactive and legacy coating absent and caps the added bytes per populated record',()=>{
  const v=snowy(), {r,add}=recorder(v);
  const vehicles=Array.from({length:32},(_,i)=>({...record(v),id:'car-'+i}));
  add(vehicles,0);
  const legacy=r.snapshot(),cleanBytes=new TextEncoder().encode(r.export()).length;
  const coated=recorder(v);
  coated.add(vehicles.map(vehicle=>({...vehicle,...recordRoadFilm(v.film)})),0);
  const newBytes=new TextEncoder().encode(coated.r.export()).length;
  expect(newBytes-cleanBytes).toBeLessThanOrEqual(32*27);
  const representative={dirt:.123456789012345,snow:.789012345678901,bonnet:.456789012345678};
  expect(recordRoadFilm(representative)).toEqual({film:[.123,.789,.457]});
  const worst=recorder(v);
  worst.add(vehicles.map(vehicle=>({...vehicle,...recordRoadFilm(representative)})),0);
  const worstBytes=new TextEncoder().encode(worst.r.export()).length;
  expect(worstBytes-cleanBytes).toBeLessThanOrEqual(32*27);
  expect(recordRoadFilm({dirt:.00049,snow:.00023,bonnet:0})).toEqual({});
  expect(recordRoadFilm({dirt:.00051,snow:0,bonnet:0})).toEqual({film:[.001,0,0]});
  expect(recordRoadFilm({dirt:.9996,snow:1,bonnet:0})).toEqual({film:[1,1,0]});
  expect(replayVehicleState(sampleReplay(legacy,0)!.vehicles[0]!).film).toBeUndefined();
  expect(recordRoadFilm(undefined)).toEqual({});
});

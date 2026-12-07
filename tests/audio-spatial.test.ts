import {describe,expect,it} from 'vitest';
import {spatialMix,selectSpatialSources,SPATIAL_VOICE_LIMIT} from '../src/audio/spatial';
import type {AudioListenerPose,SpatialAudioSource} from '../src/audio/spatial';
import {vehicleAudioVelocity,vehicleSound,replayVehicleSound} from '../src/audio/scene';
import {createVehicleState} from '../src/vehicles';
import {ReplayRecorder,importReplay,sampleReplay} from '../src/race/replay';
import type {ReplayFrame} from '../src/race/replay';
import {createCampaign} from '../src/race/campaign';
const listener:AudioListenerPose={position:{x:0,y:0,z:0},velocity:{x:0,y:0,z:0},heading:0,cockpit:false};
const source=(id='source',x=30):SpatialAudioSource=>({id,kind:'vehicle',position:{x,y:0,z:0},velocity:{x:0,y:0,z:0},rpm:2000,load:.4,cylinders:8,electric:false,turbo:0,tyreSlip:0,gear:2,siren:false,rotorSpeedRadS:0,occluded:false});
function frame(timeS:number):ReplayFrame{return {timeS,worldUtcMs:timeS*1000,progressM:timeS*20,pursuitHeat:timeS?80:20,vehicles:[{id:'player',carId:'atlas-v16',x:0,y:0,z:20*timeS,heading:0,speedMps:20,steer:0,wheelAngle:0,damage:0,velocity:{x:0,y:0,z:20},sound:{rpm:2000+timeS*2000,load:.3+timeS*.6,gear:2+timeS,slip:timeS*.5,turbo:timeS,nitro:timeS===1}}],weather:createCampaign({carId:'atlas-v16'}).weather,events:[]};}
describe('presentation-only spatial audio math',()=>{
 it('keeps attenuation, pan and Doppler invariant under a large floating-origin translation',()=>{
  const s=source();s.velocity.x=-25;const original=spatialMix(listener,s),offset={x:2_400_000,y:700,z:-3_600_000};
  expect(spatialMix({...listener,position:offset},{...s,position:{x:s.position.x+offset.x,y:offset.y,z:offset.z}})).toEqual(original);
 });
 it('pans by listener direction and attenuates distant, cabin and occluded sources',()=>{
  expect(spatialMix(listener,source()).pan).toBe(1);expect(spatialMix(listener,source('left',-30)).pan).toBe(-1);
  expect(spatialMix({...listener,heading:Math.PI/2},{...source(),position:{x:0,y:0,z:30}}).pan).toBeCloseTo(-1);
  const open=spatialMix(listener,source());expect(spatialMix(listener,source('far',300)).attenuation).toBeLessThan(open.attenuation/10);
  expect(spatialMix(listener,source('inaudible',421)).attenuation).toBe(0);
  expect(spatialMix({...listener,cockpit:true},source()).lowpassHz).toBe(7000);
  const blocked=spatialMix(listener,{...source(),occluded:true});expect(blocked.attenuation).toBeCloseTo(open.attenuation*.28);expect(blocked.lowpassHz).toBeLessThan(open.lowpassHz);
 });
 it('raises approaching pitch, lowers receding pitch and cancels equal velocities within plausible bounds',()=>{
  const approaching=source();approaching.velocity.x=-30;expect(spatialMix(listener,approaching).doppler).toBeGreaterThan(1);
  approaching.velocity.x=30;expect(spatialMix(listener,approaching).doppler).toBeLessThan(1);
  expect(spatialMix({...listener,velocity:{x:30,y:0,z:0}},approaching).doppler).toBe(1);
  approaching.velocity.x=-1000;expect(spatialMix(listener,approaching).doppler).toBe(1.25);
  approaching.velocity.x=1000;expect(spatialMix(listener,approaching).doppler).toBeCloseTo(343/(343+85));
  expect(spatialMix(listener,source('coincident',0)).doppler).toBe(1);
 });
 it('selects a stable bounded voice set and rejects duplicate/nonfinite or malformed telemetry',()=>{
  const sources=Array.from({length:32},(_,i)=>source(`actor-${String(i).padStart(2,'0')}`,10+i));
  const scene={timeS:0,listener,sources};const ids=selectSpatialSources(scene,new Set()).map(item=>item.source.id);expect(ids).toHaveLength(SPATIAL_VOICE_LIMIT);
  sources[7]!.position.x=18.5;expect(selectSpatialSources(scene,new Set(ids)).map(item=>item.source.id)).toContain(ids[7]);
  expect(()=>selectSpatialSources({...scene,sources:[sources[0]!,sources[0]!]},new Set())).toThrow(/Duplicate/);
  expect(()=>selectSpatialSources({...scene,sources:[{...source(),rpm:NaN}]},new Set())).toThrow();
  expect(()=>selectSpatialSources({...scene,sources:[{...source(),cylinders:-1}]},new Set())).toThrow();
  expect(()=>selectSpatialSources({...scene,sources:[{...source(),gear:2.5}]},new Set())).toThrow();
  expect(()=>selectSpatialSources(scene,new Set(),9)).toThrow(/budget/);
 });
 it('uses full stored vehicle rotation for motion and records real input/load, gear, tyre state',()=>{
  const state=createVehicleState('atlas-v16');state.speedMps=20;state.rotation={x:-Math.sin(Math.PI/12),y:0,z:0,w:Math.cos(Math.PI/12)};
  const velocity=vehicleAudioVelocity(state);expect(velocity.y).toBeCloseTo(10);expect(velocity.z).toBeCloseTo(20*Math.cos(Math.PI/6));
  state.gear=4;state.wheels.rearLeft.slipRatio=2;const sound=vehicleSound(state,.81);expect(sound.load).toBe(.81);expect(sound.gear).toBe(4);expect(sound.slip).toBeCloseTo(.6);
 });
});
describe('detached replay sound',()=>{
 it('records, exports, imports and interpolates measured sound without changing source telemetry',()=>{
  const recorder=new ReplayRecorder('synthetic-audio-fixture','fixturehash'),a=frame(0),b=frame(1);recorder.record(a);recorder.record(b);a.vehicles[0]!.sound!.rpm=9999;
  const replay=importReplay(recorder.export(),'synthetic-audio-fixture','fixturehash'),before=JSON.stringify(replay),mid=sampleReplay(replay,.5)!;
  expect(mid.vehicles[0]!.sound).toMatchObject({rpm:3000,gear:2,slip:.25,turbo:.5,nitro:false});expect(mid.vehicles[0]!.sound!.load).toBeCloseTo(.6);expect(mid.pursuitHeat).toBe(50);
  expect(replayVehicleSound(mid.vehicles[0]!).rpm).toBe(3000);mid.vehicles[0]!.sound!.rpm=100;
  expect(JSON.stringify(replay)).toBe(before);expect(replay.frames[0]!.vehicles[0]!.sound!.rpm).toBe(2000);
 });
 it('accepts old v1 scenes with an explicit estimate and rejects corrupt optional audio fields',()=>{
  const old=frame(0);delete old.vehicles[0]!.sound;delete old.vehicles[0]!.velocity;delete old.pursuitHeat;
  const recorder=new ReplayRecorder('fixture','hash');expect(recorder.record(old)).toBe(true);expect(replayVehicleSound(old.vehicles[0]!).nitro).toBe(false);
  for(const change of [(f:ReplayFrame)=>{f.vehicles[0]!.sound!.rpm=Infinity;},(f:ReplayFrame)=>{f.vehicles[0]!.sound!.gear=2.2;},(f:ReplayFrame)=>{f.vehicles[0]!.velocity!.x=1000;},(f:ReplayFrame)=>{f.pursuitHeat=101;},(f:ReplayFrame)=>{Reflect.set(f.vehicles[0]!,'sound',null);}]){const bad=frame(1);change(bad);expect(()=>recorder.record(bad)).toThrow();}
 });
});

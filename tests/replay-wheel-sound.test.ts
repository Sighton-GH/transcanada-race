import {expect,it} from 'vitest';
import {createVehicleState,WHEEL_IDS} from '../src/vehicles';
import {createWeather} from '../src/race/weather';
import {ReplayRecorder,importReplay,sampleReplay,MAX_REPLAY_BYTES,type ReplayVehicle} from '../src/race/replay';
import {encodeReplayFile,decodeReplayFile} from '../src/race/replay-file';
import {captureWheelSound,validReplayWheelSound,type ReplayWheelSound} from '../src/race/replay-wheel-sound';
import {replayVehicleState} from '../src/render/replay-vehicle';
import {shoulderContact} from '../src/render/weather';
import {wheelSlip,scrub} from '../src/audio/road';
import {tyreMix} from '../src/audio/timbre';
const make=(wheelSound?:ReplayWheelSound):ReplayVehicle=>({id:'player',carId:'atlas-v16',x:0,y:1,z:0,heading:0,speedMps:25,steer:0,wheelAngle:0,damage:0,...(wheelSound?{wheelSound}:{})});
const frame=(t:number,vehicle:ReplayVehicle)=>({timeS:t,worldUtcMs:t*1000,progressM:0,weather:createWeather(1,'summer'),events:[],vehicles:[vehicle]});
it('matches actual tyre scrub and gravel-wake eligibility from each captured grounded wheel',async()=>{
 const v=createVehicleState('atlas-v16');
 v.speedMps=25;const w=v.wheels;
 for(const wheel of Object.values(w)){wheel.grounded=false;wheel.slipRatio=2;wheel.slipAngleRad=.3;}
 const r=new ReplayRecorder('fixture','hash');
 r.record(frame(0,make(captureWheelSound(w))));
 w.rearRight.grounded=true;w.rearRight.slipRatio=10;w.rearRight.slipAngleRad=.2;
 const live=WHEEL_IDS.map(key=>wheelSlip(w[key]));
 r.record(frame(.2,make(captureWheelSound(w))));
 const data=await decodeReplayFile(await encodeReplayFile(r.snapshot()),'fixture','hash');
 const air=replayVehicleState(sampleReplay(data,0)!.vehicles[0]!);
 expect(shoulderContact(5,.8,-4,4,air.wheels.rearLeft.grounded,air.wheels.rearRight.grounded)).toBe(0);
 expect(scrub(WHEEL_IDS.map(key=>wheelSlip(air.wheels[key])),.9,25).squeal).toBe(0);
 const grounded=replayVehicleState(sampleReplay(data,.2)!.vehicles[0]!);
 expect(shoulderContact(5,.8,-4,4,grounded.wheels.rearLeft.grounded,grounded.wheels.rearRight.grounded)).toBe(2);
 const reconstructed=WHEEL_IDS.map(key=>wheelSlip(grounded.wheels[key]));
 // Extreme slip is audibly saturated; the compact value does not change
 // volume, pitch, or contact selection.
 expect(tyreMix(reconstructed[3],25)).toEqual(tyreMix(live[3],25));
 expect(scrub(reconstructed,0,25)).toEqual(scrub(live,0,25));
 expect(replayVehicleState(sampleReplay(data,.1)!.vehicles[0]!).wheels.rearRight.grounded).toBe(false);
 expect(w.rearRight.slipRatio).toBe(10);
});
it('interpolates actual slip only while each contact persists, and keeps legacy absent',()=>{
 const r=new ReplayRecorder('fixture','hash');
 r.record(frame(0,make([3,1000,3000,0,0])));
 r.record(frame(.2,make([5,2000,0,3000,0])));
 const data=importReplay(r.export(),'fixture','hash'),mid=sampleReplay(data,.1)!.vehicles[0]!;
 expect(mid.wheelSound).toEqual([3,1500,3000,0,0]);
 expect(sampleReplay(data,.2)!.vehicles[0]!.wheelSound).toEqual([5,2000,0,3000,0]);
 expect(sampleReplay(data,0)!.vehicles[0]!.wheelSound).toEqual([3,1000,3000,0,0]);
 const legacy=structuredClone(data);for(const f of legacy.frames)delete f.vehicles[0]!.wheelSound;
 expect(sampleReplay(importReplay(JSON.stringify(legacy),'fixture','hash'),.1)!.vehicles[0]!.wheelSound).toBeUndefined();
});
it.each([null,[],[16,0,0,0,0],[-1,0,0,0,0],[15,4501,0,0,0],[0,1,0,0,0],[15,0,.5,0,0],[15,0,0,0,0,0]].map(value=>({value})))('rejects malformed wheel sound $value',({value})=>{
 const r=new ReplayRecorder('fixture','hash');r.record(frame(0,make([15,0,0,0,0])));
 const data=r.snapshot();Object.assign(data.frames[0]!.vehicles[0]!,{wheelSound:value});
 expect(()=>importReplay(JSON.stringify(data),'fixture','hash')).toThrow(/wheel sound/);
});
it('bounds player contact telemetry to a compact tuple for the full 1800-frame replay',()=>{
 const max:ReplayWheelSound=[15,4500,4500,4500,4500],legacy=new ReplayRecorder('fixture','hash'),modern=new ReplayRecorder('fixture','hash');
 expect(validReplayWheelSound(max)).toBe(true);
 for(let i=0;i<1800;i++){
  const t=i*.2;legacy.record(frame(t,make()));modern.record(frame(t,make(max)));
 }
 const old=legacy.export(),result=modern.export(),bytes=(v:string)=>new TextEncoder().encode(v).length;
 expect(modern.snapshot().frames.length).toBe(1800);
 expect(bytes(result)).toBeLessThanOrEqual(MAX_REPLAY_BYTES);
 expect(bytes(result)-bytes(old)).toBeLessThanOrEqual(1800*40);
});

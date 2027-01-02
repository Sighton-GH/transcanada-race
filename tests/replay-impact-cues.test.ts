import {expect,it} from 'vitest';
import {ReplayRecorder,importReplay,replayImpactsBetween,MAX_REPLAY_BYTES,type ReplayFrame} from '../src/race/replay';
import {MAX_REPLAY_IMPACTS_PER_FRAME,validReplayImpacts,type ReplayImpact} from '../src/race/replay-impacts';
import {createWeather} from '../src/race/weather';
import {encodeReplayFile,decodeReplayFile} from '../src/race/replay-file';
const frame=(timeS:number):ReplayFrame=>({timeS,worldUtcMs:timeS*1000,progressM:0,weather:createWeather(1,'summer'),events:[],vehicles:[{id:'player',carId:'atlas-v16',x:0,y:1,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0}]});
const cue=(timeS:number,side:ReplayImpact['side']='front'):ReplayImpact=>({timeS,deltaVMps:12,side});
it('retains precise between-frame collision time in bounded compressed data and crosses each once',async()=>{
 const r=new ReplayRecorder('fixture','hash');
 r.record(frame(0));const first=cue(1/120,'left'),second=cue(7/120,'right');
 expect(r.noteImpact(first)).toBe(true);expect(r.noteImpact(second)).toBe(true);
 expect(r.record(frame(.05))).toBe(false);expect(r.hasPendingImpact(.05)).toBe(true);
 r.record(frame(.1));r.record(frame(.2));
 const data=await decodeReplayFile(await encodeReplayFile(r.snapshot()),'fixture','hash');
 expect(data.frames[1]!.impacts).toEqual([first,second]);expect(data.frames[0]).not.toHaveProperty('impacts');expect(data.frames[2]).not.toHaveProperty('impacts');
 expect(r.hasPendingImpact(.2)).toBe(false);
 expect(replayImpactsBetween(data,0,.005)).toEqual([]);
 expect(replayImpactsBetween(data,.005,first.timeS)).toEqual([first]);
 expect(replayImpactsBetween(data,first.timeS,.04)).toEqual([]);
 expect(replayImpactsBetween(data,.04,.08)).toEqual([second]);
 expect(replayImpactsBetween(data,.08,.2)).toEqual([]);
 expect(replayImpactsBetween(data,.08,.01)).toEqual([]);
 const copied=replayImpactsBetween(data,0,.2);copied[0]!.deltaVMps=900;expect(data.frames[1]!.impacts![0]).toEqual(first);
});
it('discards pre-window collision cues as the replay rolls and never invents legacy damage sounds',()=>{
 const r=new ReplayRecorder('fixture','hash',10,2);
 r.record(frame(0));r.noteImpact(cue(.03));r.record(frame(.1));r.noteImpact(cue(.13));r.record(frame(.2));
 const data=importReplay(r.export(),'fixture','hash');
 expect(data.frames.map(f=>f.timeS)).toEqual([.1,.2]);
 // Cue from before the first retained image must never be played, even
 // though that cue shares the first frame's stored event list.
 expect(replayImpactsBetween(data,.1,.2)).toEqual([cue(.13)]);
 expect(replayImpactsBetween(data,0,.2)).toEqual([cue(.13)]);
 const legacy=structuredClone(data);for(const f of legacy.frames){delete f.impacts;f.vehicles[0]!.damage=.8;}
 expect(replayImpactsBetween(importReplay(JSON.stringify(legacy),'fixture','hash'),.1,.2)).toEqual([]);
 r.noteImpact(cue(.25));r.clear();r.record(frame(0));r.record(frame(.3));expect(r.snapshot().frames.every(f=>!f.impacts)).toBe(true);
});
it('bounds even a 1Hz full physics-step impact queue and rejects duplicates, out-of-order and invalid event time',()=>{
 const r=new ReplayRecorder('fixture','hash',1);
 r.record(frame(0));
 const first=cue(1/120);expect(r.noteImpact(first)).toBe(true);
 expect(r.noteImpact(first)).toBe(false);expect(r.noteImpact(cue(0))).toBe(false);
 for(let i=2;i<=MAX_REPLAY_IMPACTS_PER_FRAME;i++)expect(r.noteImpact(cue(i/120))).toBe(true);
 expect(r.noteImpact(cue(2))).toBe(false);
 // Forced terminal frame uses the same bounded byte budget.
 expect(r.record(frame(1.2),true)).toBe(true);
 expect(r.snapshot().frames[1]!.impacts).toHaveLength(MAX_REPLAY_IMPACTS_PER_FRAME);
 expect(new TextEncoder().encode(r.export()).length).toBeLessThan(MAX_REPLAY_BYTES);
});
it.each([null,[{timeS:.1,deltaVMps:1,side:'front'}],[{timeS:.1,deltaVMps:1001,side:'front'}],[{timeS:.1,deltaVMps:12,side:'up'}],[{timeS:.3,deltaVMps:12,side:'front'}],[cue(.15),cue(.15)],[cue(.15),cue(.12)],[cue(.05)],[{...cue(.15),other:'unused'}]].map(value=>({value})))('rejects invalid collision cue/time $value',({value})=>{
 const r=new ReplayRecorder('fixture','hash');r.record(frame(.1));r.record(frame(.2));
 const data=r.snapshot();Object.assign(data.frames[1]!,{impacts:value});
 expect(()=>importReplay(JSON.stringify(data),'fixture','hash')).toThrow(/impact/);
});
it('does not accept or serialize out-of-range pending impacts',()=>{
 const r=new ReplayRecorder('fixture','hash');
 r.record(frame(0));
 expect(r.noteImpact({...cue(.02),deltaVMps:NaN})).toBe(false);
 expect(validReplayImpacts([cue(.25)],.2)).toBe(false);
 expect(r.noteImpact(cue(.02))).toBe(true);r.record(frame(.1));expect(r.snapshot().frames[1]!.impacts).toEqual([cue(.02)]);
});

import {expect,it} from 'vitest';
import {ReplayRecorder,MAX_REPLAY_BYTES,importReplay,sampleReplay,type ReplayFrame} from '../src/race/replay';
import {createWeather} from '../src/race/weather';
const frame=(timeS:number,damage=0):ReplayFrame=>({timeS,worldUtcMs:1000*timeS,progressM:0,events:[],weather:createWeather(1,'summer'),vehicles:[{id:'player',carId:'atlas-v16',x:0,y:1,z:0,heading:0,speedMps:0,steer:0,wheelAngle:0,damage,...(damage===1?{destroyed:true}:{})}]});
it('retains a terminal frame before the sampling interval without duplicates or changing the bounded rolling window',()=>{
 const r=new ReplayRecorder('fixture','hash',10,2);
 expect(r.record(frame(0))).toBe(true);
 expect(r.record(frame(.1))).toBe(true);
 expect(r.record(frame(.105))).toBe(false);
 expect(r.record(frame(.105,1),true)).toBe(true);
 expect(r.record(frame(.105,0),true)).toBe(false);
 expect(()=>r.record(frame(.104),true)).toThrow(/monotonic/);
 const data=importReplay(r.export(),'fixture','hash');
 expect(data.frames.map(f=>f.timeS)).toEqual([.1,.105]);
 expect(sampleReplay(data,.105)!.vehicles[0]!.destroyed).toBe(true);
 expect(sampleReplay(data,.104)!.vehicles[0]!.destroyed).toBeUndefined();
 expect(new TextEncoder().encode(r.export()).length).toBeLessThan(MAX_REPLAY_BYTES);
});
it('uses the same validated byte budget when the last frame is forced',()=>{
 const r=new ReplayRecorder('fixture','hash');
 const make=(timeS:number)=>{const f=frame(timeS);f.events=Array.from({length:64},(_,i)=>'event-'+i+'-'.repeat(480));return f;};
 for(let i=0;i<300;i++)r.record(make(i*.2));
 expect(r.record(make(59.805),true)).toBe(true);
 const exported=r.export(),data=importReplay(exported,'fixture','hash');
 expect(new TextEncoder().encode(exported).length).toBeLessThanOrEqual(MAX_REPLAY_BYTES);
 expect(data.frames.at(-1)!.timeS).toBe(59.805);
 expect(data.frames.length).toBeLessThan(301);expect(data.frames.length).toBeLessThanOrEqual(data.capacity);
});

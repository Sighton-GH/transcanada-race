import {expect,it} from 'vitest';
import {usableSight} from '../src/ai/chain';
import {cargoKind} from '../src/world/scene-loads';
it.each([40,110,200,330])('loses sight in spray at %d',v=>expect(usableSight(.7,1,v/3.6,1)).toBeLessThan(usableSight(0,0,v/3.6,.3)));
it('spills only haulers',()=>{expect(cargoKind('traffic-logs')).toBe(0);expect(cargoKind('police-sedan')).toBe(-1)});
import {restartLimit} from '../src/ai/chain';
it('clears the restart cap even for a stationary hauler',()=>{
 expect(restartLimit(3,4,0,true)).toBe(0);
 expect(restartLimit(5,4,0,true)).toBeLessThan(restartLimit(5,4,0,false));
 expect(restartLimit(10,4,0,true)).toBe(Infinity);
});
import {queueLook} from '../src/ai/chain';
it('passes a crash beside the lane slowly, never at a crawl, and stops behind one in it',()=>{
 const route={length:9000,sample:(z:number)=>({x:0,z,heading:0,grade:0})} as never,weather={fog:0,wetness:0,temperatureC:15} as never;
 const car=(id:string,progressM:number,laneOffsetM:number,speedMps:number,more={})=>({id,progressM,laneOffsetM,direction:1,targetSpeedMps:30,initialTargetSpeedMps:30,vehicle:{speedMps,definitionId:'traffic-sedan',position:{x:laneOffsetM,y:0,z:progressM}},...more});
 for(const gap of [8,25,60])for(const beside of [true,false]){
  const me=car('traffic-1',1000,5.3,15),wreck=car('traffic-2',1000+gap,beside?10.8:5.3,0,{incident:{time:0}});
  queueLook(me as never,[me,wreck] as never,route,weather,5);
  if(beside){expect(me.targetSpeedMps).toBeGreaterThanOrEqual(18);expect(me.targetSpeedMps).toBeLessThan(30);}
  else expect(me.targetSpeedMps).toBeLessThan(gap<20?.1:25);
 }
});
it('stops well back from a wreck half in its lane, wherever that was heading',()=>{
 const route={length:9000,sample:(z:number)=>({x:0,z,heading:0,grade:0})} as never,weather={fog:0,wetness:0,temperatureC:15} as never;
 const car=(id:string,progressM:number,laneOffsetM:number,x:number,speedMps:number,more={})=>({id,progressM,laneOffsetM,direction:1,targetSpeedMps:30,initialTargetSpeedMps:30,vehicle:{speedMps,definitionId:'traffic-sedan',position:{x,y:0,z:progressM}},...more});
 const me=car('traffic-1',1000,7.2,7.2,1),wreck=car('traffic-2',1014,10.8,9,0,{incident:{time:0}});
 queueLook(me as never,[me,wreck] as never,route,weather,5);expect(me.targetSpeedMps).toBeLessThan(1);
});

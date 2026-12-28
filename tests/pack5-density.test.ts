import {expect,it} from 'vitest';
import {reachable} from '../src/ai/far-traffic';
import {pick} from '../src/trials/pack-5';
it.each([40,110,200,330])('wakes oncoming traffic at %d',speed=>{
 const v=speed/3.6+25;
 expect(reachable(3*v,v)).toBe(true);
 expect(reachable(-3*v,v)).toBe(false);
});
it('isolates trial names',()=>expect(pick('dense',{now:'',a:''},'now','other:a,dense:z')).toBe('now'));
import {catching} from '../src/ai/physical-agents';
it.each([40,110,200,330])('restores full bodies before merging at %d',speed=>{
 const closing=speed/3.6;
 expect(catching(1.6*closing,closing,6,true)).toBe(true);
 expect(catching(-1.6*closing,closing,6,true)).toBe(false);
});
it('holds a body longer than it takes to wake it',()=>{
 expect(catching(11,0,5,true)).toBe(false);
 expect(catching(11,0,5,false)).toBe(true);
});
import {scanRoad} from '../src/ai/chain';
import type {WorldRoute} from '../src/world/route';
it.each([1,-1])('finds a crest in direction %i',d=>{
 const road={length:1200,sample:(s:number)=>({heading:0,grade:s<600?.05:-.05})} as WorldRoute;
 expect(scanRoad(road,600-50*d,d,250)).toBe(70);
});
import {probeDue} from '../src/vehicles/deck-probe';
it.each([10,25,55])('distributes direct wheel rays at %d m/s',speed=>{
 for(const mode of ['a','b'] as const){
  const wheelHits=[0,0,0,0];
  for(let step=0;step<48;step++){
   let rays=0;
   for(let i=0;i<4;i++)if(probeDue(step,i,1,speed,mode)){rays++;wheelHits[i]++}
   expect(rays).toBeLessThanOrEqual(1);
  }
  expect(new Set(wheelHits).size).toBe(1);
  expect(wheelHits[0]).toBeGreaterThanOrEqual(3);
 }
});

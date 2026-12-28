import {expect,it} from 'vitest';
import {pack4} from '../src/trials/pack-4';
import {appendRailRun} from '../src/world/median-rails';
for(const kind of ['cable','w-beam'] as const)it('caps both ends of '+kind,()=>{
 const old=pack4.protection;
 function count(mode:string){
   pack4.protection=mode;
   const p:number[]=[],uv:number[]=[],f:number[]=[];
   appendRailRun(kind,[0,7].map(s=>({base:[0,0,s],chainage:s,across:[1,0]})),p,uv,f);
   expect(p.length*2).toBe(uv.length*3);
   return f.length;
 }
 try{expect(count('a')).toBeGreaterThan(count('now'));}finally{pack4.protection=old;}
});
import {damHeight} from '../src/world/highway-walls';
it('tapers the dam into both banks',()=>{
 expect(damHeight(-6)).toEqual(damHeight(6));
 expect(damHeight(5)).toBeLessThan(damHeight(4));
});
import {netSpan} from '../src/world/land-landmarks';
it('ends rock mesh at missing terrain and sharp drops',()=>{
 const p={x:0,y:0,z:0};
 expect(netSpan(p,{x:1,y:1,z:1})).toBe(true);
 expect(netSpan(p,{x:1,y:5,z:0})).toBe(false);
 expect(netSpan(p,{x:4,y:1,z:0})).toBe(false);
});
import {mergePaths} from '../src/world/highway-walls';
it('uses measured avalanche width in preference to overlapping warning sites',()=>{
 expect(mergePaths([110,260],[['avalanche',100,50],['crossing',200,22]])).toEqual([[100,50],[260,72]]);
});
it('unions overlapping avalanche surveys and preserves outer limits',()=>{
 expect(mergePaths([],[['avalanche',80,40],['avalanche',110,40]])).toEqual([[95,70]]);
});
import {crossingClearance} from '../src/world/highway-structures';
it('uses the surveyed half width at neighbouring crossings',()=>{
 expect(crossingClearance(20,150)).toBe(22);
 expect(crossingClearance(80,40)).toBe(40);
});

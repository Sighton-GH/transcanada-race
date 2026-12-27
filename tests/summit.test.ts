import {it,expect} from 'vitest';
import {summitArches} from '../src/world/land-notices';
import {SITES} from '../src/world/land-sites';
it('retains a minor opening',()=>expect(summitArches[1][2]).toBeLessThan(summitArches[0][2]));
it('has a finite apron at every stop',()=>{for(const s of SITES){expect(s.ring.length).toBeGreaterThan(2);expect(s.ring.flat().every(Number.isFinite)).toBe(true);}});
import {medianConflict,type LinkPlan} from '../src/world/road-links';
import type {WorldRoute} from '../src/world/route';
it('does not infer a median where carriageway data ends',()=>{
 const route={hasOppositeCarriageway:()=>false} as unknown as WorldRoute;
 const link={leaves:{carriageway:'with'},spec:{median:true},rows:[{u:0,s:20},{u:4,s:24}]} as unknown as LinkPlan;
 expect(medianConflict(route,link)?.s).toBe(20);
});
import {servicePavement,touchesStop} from '../src/world/land-stops';
it('retains the middle of a lane when both ends are out of tile',()=>{
 const bounds={x0:0,x1:10,z0:0,z1:10};
 expect(touchesStop([{x:-50,z:5},{x:60,z:5}],bounds,2)).toBe(true);
 expect(touchesStop([{x:-50,z:20},{x:60,z:20}],bounds,2)).toBe(false);
});
it('keeps the centre of each service site clear of planting',()=>{
 const route={frame:{toLocal:({lat,lon}:{lat:number;lon:number})=>({x:lon*71000,z:lat*111000,y:0})}} as unknown as WorldRoute;
 for(const site of SITES){
   const x=site.ring.reduce((a,p)=>a+p[1]*71000,0)/site.ring.length;
   const z=site.ring.reduce((a,p)=>a+p[0]*111000,0)/site.ring.length;
   expect(servicePavement(route,{x0:x-1,x1:x+1,z0:z-1,z1:z+1})?.(x,z)).toBe(true);
 }
});

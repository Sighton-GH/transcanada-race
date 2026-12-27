import {it,expect} from 'vitest';
import {profileFaults} from '../src/world/link-profile';
import {lowChannel} from '../src/world/channel';
import {tunnelSpans} from '../src/world/tunnel-lining';
import {regionAt} from '../src/world/land-classes';
/** Synthetic ten kilometres, with the origin and crossing away from Highway 1. */
const points=Array.from({length:2001},(_,i)=>{
  const s=i*5;
  return {chainage:s,u:s,x:s,z:0,y:20+Math.max(0,Math.min(120,(s-7200)*.08)),
    structure:s>=2200&&s<2260?'bridge':s>=3300&&s<3900?'tunnel':'road'};
});
const route={id:'fictional-birch',points,undivided:true,river:[{x:2230,z:-90,y:8},{x:2230,z:90,y:7}],
  junction:[{x:5000,z:-160},{x:5000,z:0},{x:5000,z:200}],
  town:Array.from({length:16},(_,i)=>({x:5040+i*22,z:35}))};
it('preserves tunnel and water separation',()=>{
 expect(tunnelSpans(route).length).toBeGreaterThan(0);
 expect(Math.max(...lowChannel(route.river.map(p=>p.y)))).toBeLessThan(points[446].y);
});
it('finds the hill break after town',()=>{
 expect(route.junction[1].x).toBeLessThan(route.town[0].x);
 expect(profileFaults(points).length).toBeGreaterThan(0);
 expect(points.at(-1)?.u).toBe(10000);
});
it('retains the original first and last regions',()=>{
 expect(regionAt(0)).toBe('north-shore');
 expect(regionAt(943900)).toBe('rockies');
});
import {isMain} from '../scripts/road-links/compile';
it('selects a different signed highway without inheriting provincial aliases',()=>{
 expect(isMain({highway:'primary',ref:'FC 42;R9'},['FC 42'])).toBe(true);
 expect(isMain({highway:'primary',ref:'BC 1'},['FC 42'])).toBe(false);
 expect(isMain({highway:'motorway',ref:'TCH 1'})).toBe(true);
});

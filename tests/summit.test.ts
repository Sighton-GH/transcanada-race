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

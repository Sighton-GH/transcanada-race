import {expect,it} from 'vitest';
import {THINGS} from '../src/world/land-classes';
// @ts-expect-error offline compiler.
import {supplementThingStyles,LOW_CLARIFIER_STYLE} from '../scripts/surroundings/thing-style-supplements.mjs';
it('annotates only an existing mapped tank, without changing its location or size',()=>{
 const route={id:'r',frame:{origin:{height:0},toLocal:({lat,lon}:{lat:number;lon:number})=>({x:lon,z:lat})}};
 const original=[THINGS.tank,40,40,0,160],unrelated=[THINGS.tank,120,120,0,160];
 const cells={'0,0':{i:0,j:0,things:[original,unrelated]}};
 const record={routeId:'r',ways:[{wayId:1,tags:{man_made:'storage_tank'},points:[[11,20,12],[12,28,20],[13,20,28],[14,12,20],[11,20,12]]}]};
 expect(supplementThingStyles(route,cells,[record])).toHaveLength(1);expect(cells['0,0'].things).toEqual([[...original,LOW_CLARIFIER_STYLE],unrelated]);
 expect(supplementThingStyles(route,cells,[record])).toEqual([]);
});

import {it,expect} from 'vitest';
import {waterSamples} from '../scripts/audit-land.mjs';
const square=(l:number,r:number)=>[{x:l,z:l},{x:r,z:l},{x:r,z:r},{x:l,z:r}];
it('avoids island interiors',()=>expect([...waterSamples([square(0,6),square(2,4)],1)]).toHaveLength(32));
it('samples small ponds',()=>expect([...waterSamples([square(0,2)])]).toEqual([{x:1,z:1}]));

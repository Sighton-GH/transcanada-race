import {it,expect} from 'vitest';
import {waterSamples} from '../scripts/audit-land.mjs';
const square=(l:number,r:number)=>[{x:l,z:l},{x:r,z:l},{x:r,z:r},{x:l,z:r}];
it('avoids island interiors',()=>expect([...waterSamples([square(0,6),square(2,4)],1)]).toHaveLength(32));
it('samples small ponds',()=>expect([...waterSamples([square(0,2)])]).toEqual([{x:1,z:1}]));
it('takes a river from banks mapped in parts, without closing each part on its own',()=>{
  const bank=(...p:[number,number][])=>p.map(([x,z])=>({x,z}));
  const parts=[bank([0,0],[0,40],[40,40]),bank([10,0],[10,30],[40,30]),bank([0,0],[10,0]),bank([40,30],[40,40])];
  const inside=[...waterSamples(parts,2,false)];
  expect(inside).not.toHaveLength(0);
  expect(inside.every(p=>p.x<10||p.z>30)).toBe(true);
});

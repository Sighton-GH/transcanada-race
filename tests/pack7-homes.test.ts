import {expect,it} from 'vitest';
import {frontage} from '../src/world/frontage';
import {LAND} from '../src/world/land-classes';
const b={id:'x',ring:[{x:0,z:0},{x:10,z:0},{x:10,z:8},{x:0,z:8}],baseY:0,topY:5,bbox:[0,0,10,8] as const};
it('faces a street',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.none)?.dx).toBe(1));
it('never crosses a river',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.water)).toBeUndefined());
import {facadeMatrices} from '../src/world/facade-mesh';
it('recovers transformed axes from section points',()=>{
 const m=facadeMatrices(Float32Array.of(8,2,3,8,2,5,8,6,3,7,2,3));
 expect(Array.from(m)).toEqual([0,0,2,0,0,4,0,0,-1,0,0,0,8,2,3,1]);
});

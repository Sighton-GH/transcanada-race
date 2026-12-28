import {expect,it} from 'vitest';
import {frontage} from '../src/world/frontage';
import {LAND} from '../src/world/land-classes';
const b={id:'x',ring:[{x:0,z:0},{x:10,z:0},{x:10,z:8},{x:0,z:8}],baseY:0,topY:5,bbox:[0,0,10,8] as const};
it('faces a street',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.none)?.dx).toBe(1));
it('never crosses a river',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.water)).toBeUndefined());

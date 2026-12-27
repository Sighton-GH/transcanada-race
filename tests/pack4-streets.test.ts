import {it,expect} from 'vitest';
import {curbHeight,crossDistance} from '../src/world/street-detail';
it('lowers both ends of a zebra crossing',()=>expect(curbHeight(0)).toBeLessThan(curbHeight(4)));
it('limits ramp extent to the crossing segment',()=>{
 const p=new Float32Array([0,0,0,8,0,0]);
 expect(crossDistance(p,[0],4,0)).toBe(0);
 expect(crossDistance(p,[0],11,4)).toBe(5);
});

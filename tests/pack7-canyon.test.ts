import {it,expect} from 'vitest';
import {projectedError,cliffLayer} from '../src/world/canyon-error';
it('reserves detail for visible slopes',()=>{
 expect(projectedError(8,.8,100,true)).toBeGreaterThan(3);
 expect(projectedError(8,.8,100,false)).toBe(0);
});
it('fades beside the road and at range',()=>{for(const d of [2,180])expect(Math.abs(cliffLayer(20,5,18,d))).toBe(0);});

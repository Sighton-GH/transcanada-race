import {it,expect} from 'vitest';
import {ballastLevel} from '../src/world/land-rails';
import {cutStructureBed} from '../src/world/structure-bed';
it('keeps the railway shoulder in the bank',()=>{
 expect(ballastLevel(7,18)).toBe(7.25);
 expect(ballastLevel(7,0)).toBeCloseTo(6.76);
});
it('reveals a slab while retaining ground below it',()=>{
 const p=Float32Array.of(1,2.02,1,1,-3,1);
 expect(cutStructureBed(p,{positions:[0,2,0,4,2,0,0,2,4],indices:[0,1,2]})).toBe(1);
 expect(p[1]).toBeLessThan(2);
 expect(p[4]).toBe(-3);
});

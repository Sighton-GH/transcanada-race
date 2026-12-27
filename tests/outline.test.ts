import {expect,it} from 'vitest';
import {outline,duplicates} from '../src/world/outline.mjs';
const box=(x:number)=>outline([{x,z:0},{x:x+10,z:0},{x:x+10,z:5},{x,z:5}]);
it('rejects duplicate sources',()=>expect(duplicates(box(0),box(2))).toBe(true));
it('keeps terraced neighbours',()=>expect(duplicates(box(0),box(10))).toBe(false));
import {overlap} from '../src/world/outline.mjs';
it('integrates thin diagonal intersections',()=>{
 const a=outline([{x:0,z:0},{x:1,z:0},{x:101,z:100},{x:100,z:100}]);
 expect(overlap(a,a)).toBeCloseTo(1);
 expect(overlap(box(0),box(4))).toBeCloseTo(.6);
});

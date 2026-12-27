import {expect,it} from 'vitest';
import {outline,duplicates} from '../src/world/outline.mjs';
const box=(x:number)=>outline([{x,z:0},{x:x+10,z:0},{x:x+10,z:5},{x,z:5}]);
it('rejects duplicate sources',()=>expect(duplicates(box(0),box(2))).toBe(true));
it('keeps terraced neighbours',()=>expect(duplicates(box(0),box(10))).toBe(false));

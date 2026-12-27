import {expect,it} from 'vitest';
import {isPavedLot} from '../src/app/tile-land';
it('extends a store terrace',()=>expect(isPavedLot({use:'retail'})).toBe(true));
it('retains rural banks',()=>expect(isPavedLot({land:'farmland'})).toBe(false));
import {gradeLots} from '../src/world/lot-grade';
it('protects the road and leaves the bank beyond the lot',()=>{
 const p=Float32Array.of(0,0,0,10,6,0,0,10,5);
 const ix=Uint32Array.of(0,1,2),state=Uint8Array.of(1,2,0);
 expect(gradeLots(p,ix,state,false).grade).toBeCloseTo(.6);
 expect(gradeLots(p,ix,state,true).grade).toBeCloseTo(.04);
 expect([p[1],p[7]]).toEqual([0,10]);
});

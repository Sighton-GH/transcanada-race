import {expect,it} from 'vitest';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';
// Two triangles over x 0 to 10; the corners at x=10 lie as far outside the shore as those at x=0 lie inside.
const sheet={positions:Float32Array.of(0,5,0,10,5,0,10,5,10,0,5,10),indices:Uint32Array.of(0,2,1,0,3,2),shore:Uint8Array.of(8,72,72,8)};
it('ends the sheet at the shore, where the picture ends it',()=>{
 const drawn=drawnWater(sheet),used=Array.from(drawn.indices).map(i=>drawn.positions[i*3]!);
 expect(Math.max(...used)).toBeCloseTo(5);
 expect(Math.min(...used)).toBe(0);
});
it('leaves a sheet with no shore as it is',()=>{
 expect(drawnWater({...sheet,shore:Uint8Array.of(8,8,8,8)}).indices).toHaveLength(6);
});
it('finds no water in the air where only the hidden part stands over a drop',()=>{
 const ground={positions:Float32Array.of(-20,5.2,-20,6,5.2,-20,6,5.2,30,-20,5.2,30,7,-30,-20,40,-30,-20,40,-30,30,7,-30,30),indices:Uint32Array.of(0,2,1,0,3,2,4,6,5,4,7,6,1,7,4,1,2,7)};
 expect(hangingWater(ground,sheet).count).toBeGreaterThan(0);
 expect(hangingWater(ground,drawnWater(sheet)).count).toBe(0);
});

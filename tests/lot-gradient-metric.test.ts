import {it,expect} from 'vitest';
import {gradeLots} from '../src/world/lot-grade';
it('reports the actual steepest grade of an oblique parking-lot face rather than only its edges',()=>{
 const p=Float32Array.of(0,0,0,1,.04,0,0,.04,1),f=Uint32Array.of(0,1,2),state=Uint8Array.of(1,2,2);
 expect(gradeLots(p,f,state,false).grade).toBeCloseTo(Math.SQRT2*.04,6);
 expect(gradeLots(p,f,state,true).grade).toBeLessThanOrEqual(.0401);
});

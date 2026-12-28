import {expect,it} from 'vitest';
import {pivotRadius} from '../src/world/pivot-fit';
import {projectLot} from '../src/world/lot-grade';
it('stops before a hole in a field',()=>expect(pivotRadius(0,0,100,(x,z)=>Math.hypot(x-30,z)>4)).toBeLessThan(30));
it('pins lot boundaries while reducing diagonal slope',()=>{
 const p=Float32Array.from([0,0,0,1,.04,0,0,.04,1]);
 projectLot(p,Uint8Array.of(1,2,2),0,1,2);
 expect(p[1]).toBe(0);expect(Math.hypot(p[4],p[7])).toBeCloseTo(.04);
});

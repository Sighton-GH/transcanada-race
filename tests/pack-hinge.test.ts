import {it,expect} from 'vitest';
import {hingeAxis} from '../src/app/tree-landing';
it('pins perpendicular to the strike even on diagonal approaches',()=>{
 const a=hingeAxis(3,-4);
 expect(Math.hypot(a.x,a.z)).toBeCloseTo(1);
 expect(3*a.x-4*a.z).toBeCloseTo(0);
});

import {it,expect} from 'vitest';
import {approachFoot} from '../src/render/people';
it('limits retreat and resumed walking to actual distance travelled',()=>{
 expect(approachFoot(5,0,2,.1)).toBeCloseTo(4.8);
 expect(approachFoot(2,10,1,.1)).toBeCloseTo(2.1);
 expect(approachFoot(1,1.05,2,.1)).toBe(1.05);
});

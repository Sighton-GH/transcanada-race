import {expect,it} from 'vitest';
import {recoveryAngle} from '../src/ai/incident';
it('searches both ways along the barrier without pulling back across traffic',()=>{
 expect(recoveryAngle(0)).toBe(0);
 for(let k=1;k<=7;k+=2){
  expect(recoveryAngle(k)).toBe(-recoveryAngle(k+1));
  expect(Math.cos(recoveryAngle(k))).toBeGreaterThanOrEqual(0);
 }
});

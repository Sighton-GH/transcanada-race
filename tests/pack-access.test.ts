import {expect,it} from 'vitest';
import {clearance,responseSpeed,approachStation} from '../src/ai/incident';
it('keeps a late response at its protection point',()=>{
 expect(responseSpeed(0,200)).toBe(0);
 expect(approachStation(400,-1,100,1)).toBeGreaterThan(400);
});
it('includes the whole length when a wreck lies across the lane',()=>{
 expect(clearance(5,1,2,10,Math.PI/2,1.8)).toBeLessThan(0);
 expect(clearance(-5,-1,2,10,0,-1.8)).toBeGreaterThan(0);
});

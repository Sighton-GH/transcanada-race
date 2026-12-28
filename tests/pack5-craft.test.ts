import {it,expect} from 'vitest';
import {wakeShare} from '../src/ai/racing-craft';
it.each([40,110,200,330])('limits drag relief at %d',v=>{
 expect(wakeShare(8,0,v/3.6)).toBeLessThanOrEqual(.17);
 expect(wakeShare(8,3,v/3.6)).toBe(0);
 expect(wakeShare(-8,0,v/3.6)).toBe(0);
});
import {lapse,repairNeed} from '../src/ai/racing-craft';
import type {RivalState} from '../src/race/types';
it('gambles on dents near the finish but stops for loss of coolant',()=>{
 const r={traits:{caution:.85},vehicle:{damage:{structure:.4,powertrain:0,cooling:0},collapse:{front:0,coolant:1}}} as RivalState;
 expect(repairNeed(r,25000,'b')).toBe(true);
 expect(repairNeed(r,1000,'b')).toBe(false);
 r.vehicle.collapse!.coolant=.12;
 expect(repairNeed(r,1000,'b')).toBe(true);
});
it.each([0,4200,8400,12600])('does not step pace at sector boundary %d',m=>{
 expect(lapse(m,.5,.75,.65)).toBe(0);
 expect(lapse(m-.001,.5,.75,.65)).toBe(0);
});

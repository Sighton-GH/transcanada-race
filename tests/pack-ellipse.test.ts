import {expect,it} from 'vitest';
import {lateralReserve,launchTraction} from '../src/vehicles/handling';
it('isolates braking gains from lateral capacity',()=>{
 expect(lateralReserve(100,121,0)).toBe(100);
 expect(lateralReserve(100,121,121)).toBe(0);
 expect(lateralReserve(100,121,60.5)).toBeCloseTo(86.6,1);
});
it('drops launch traction on slippery roads and wide steering inputs',()=>{
 expect(launchTraction(0,1,0,1)).toBeGreaterThan(1);
 expect(launchTraction(0,.4,0,1)).toBe(1);
 expect(launchTraction(0,1,.3,1)).toBe(1);
 expect(launchTraction(0,1,0,0)).toBe(1);
});

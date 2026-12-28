import {it,expect} from 'vitest';
import {recoveryOffset} from '../src/ai/incident';
it.each([3.5,4.8,5.8])('keeps a %d m load clear of the cab',l=>{
 expect(recoveryOffset(true,l)-l/2).toBeCloseTo(4.95);
 expect(l/2-recoveryOffset(false,l)).toBeLessThan(1.98);
});

import {it,expect} from 'vitest';
import {wakeShare} from '../src/ai/racing-craft';
it.each([40,110,200,330])('limits drag relief at %d',v=>{
 expect(wakeShare(8,0,v/3.6)).toBeLessThanOrEqual(.17);
 expect(wakeShare(8,3,v/3.6)).toBe(0);
 expect(wakeShare(-8,0,v/3.6)).toBe(0);
});

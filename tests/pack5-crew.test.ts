import {expect,it} from 'vitest';
import {excursion,springPose,threatened} from '../src/ai/crew-motion';
it('leaves, works and returns',()=>expect([0,12,44].map(t=>excursion(t,8))).toEqual([0,1,0]));
it('cannot overshoot',()=>expect(springPose(0,1,1)).toBeLessThanOrEqual(1));
it.each([-30,30])('clears either direction',speedMps=>expect(threatened(0,speedMps,[{x:0,z:0,speedMps,heading:0,halfLengthM:2,halfWidthM:1}])).toBe(true));
import {doorSwing,stretcherSlide} from '../src/ai/crew-motion';
it('opens only for departure and return',()=>{
 expect(doorSwing(1,8)).toBe(1);expect(doorSwing(10,8)).toBe(0);
 expect(doorSwing(2*8/1.22+19,8)).toBe(1);
});
it('loads before reboarding',()=>expect(stretcherSlide(25,8)).toBe(1));

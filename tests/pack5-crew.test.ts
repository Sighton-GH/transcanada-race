import {expect,it} from 'vitest';
import {excursion,springPose,threatened} from '../src/ai/crew-motion';
it('leaves, works and returns',()=>expect([0,12,44].map(t=>excursion(t,8))).toEqual([0,1,0]));
it('cannot overshoot',()=>expect(springPose(0,1,1)).toBeLessThanOrEqual(1));
it.each([-30,30])('clears either direction',speedMps=>expect(threatened(0,speedMps,[{x:0,z:0,speedMps,heading:0,halfLengthM:2,halfWidthM:1}])).toBe(true));

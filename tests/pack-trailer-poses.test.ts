import {expect,it} from 'vitest';
import {validTrailerPoses,trailerLean} from '../src/vehicles/traffic-rigs';
it('accepts old records and requires one normalized pose per coupled unit',()=>{
 const poses=new Array(34).fill(0);
 poses[6]=1;poses[22]=Math.SQRT1_2;poses[23]=Math.SQRT1_2;
 expect(validTrailerPoses(undefined,'traffic-semi')).toBe(true);
 expect(validTrailerPoses(poses,'traffic-btrain')).toBe(true);
 expect(validTrailerPoses(poses,'traffic-logs')).toBe(false);
 expect(trailerLean(poses)).toBeCloseTo(1);
 poses[6]=0;
 expect(validTrailerPoses(poses,'traffic-btrain')).toBe(false);
});

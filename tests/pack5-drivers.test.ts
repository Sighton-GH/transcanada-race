import {it,expect} from 'vitest';
import {driverProfile,mergeRoom} from '../src/ai/driver-profile';
it('repeats a driver without consuming simulation RNG',()=>{
 expect(driverProfile(7,'bus')).toEqual(driverProfile(7,'bus'));
 expect(driverProfile(8,'bus')).not.toEqual(driverProfile(7,'bus'));
});
it.each([40,110,200,330])('waits for closing traffic at %d',v=>expect(mergeRoom(20,v/3.6,.7)).toBe(false));

import {expect,it} from 'vitest';
import {launchFactor,tyreScale,springScale} from '../src/vehicles/handling';
it('tapers launch assist',()=>expect(launchFactor(35)).toBe(1));
it('softens heavily loaded tyres',()=>expect(tyreScale(8000,4000)).toBeLessThan(1));
it('keeps a bounded ride',()=>expect(springScale(52000)).toBe(.91));
import {brakeSplit,SeatMotion} from '../src/vehicles/handling';
it('moves bias forward with transferred weight',()=>expect(brakeSplit(7600,2400,.6)).toBeGreaterThan(.7));
it('settles under sustained load and resets immediately for reduced motion',()=>{
 const motion=new SeatMotion();
 for(let i=0;i<240;i++)motion.step(1900,10,-11,1/120);
 expect(motion.roll*180/Math.PI).toBeCloseTo(2.64,1);
 expect(motion.pitch*180/Math.PI).toBeGreaterThan(1);
 motion.reset();expect(motion.roll).toBe(0);
});

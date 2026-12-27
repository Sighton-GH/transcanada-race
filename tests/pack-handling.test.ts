import {expect,it} from 'vitest';
import {launchFactor,tyreScale,springScale} from '../src/vehicles/handling';
it('tapers launch assist',()=>expect(launchFactor(35)).toBe(1));
it('softens heavily loaded tyres',()=>expect(tyreScale(8000,4000)).toBeLessThan(1));
it('keeps a bounded ride',()=>expect(springScale(52000)).toBe(.91));

import {expect,it} from 'vitest';
import {units} from '../src/vehicles/traffic-rigs';
import {rigLimit,trailerMargin} from '../src/ai/haul';
for(const [id,parts] of Object.entries(units))it(id+' leaves width in a turn',()=>{
 const length=parts.reduce<number>((a,b)=>a+b,0);
 expect(trailerMargin(.1,4,length)).toBeGreaterThan(0);
 expect(rigLimit(.02,.1,length,.35)).toBeLessThan(rigLimit(.02,.1,length,1));
});
import {mergeClearance} from '../src/ai/haul';
it('waits longer for a closing rig on ice',()=>expect(mergeClearance(12,15,.25)).toBeGreaterThan(mergeClearance(12,15,1)));

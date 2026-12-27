import {expect,it} from 'vitest';
import {recoveryStep,validRecovery,SALVAGE_SECONDS,type Incident} from '../src/ai/incident';
const scene=():Incident=>({time:0,station:100,sent:0,next:1});
it('finishes recovery even when the pulls oscillate between two barriers',()=>{
 const incident=scene();
 for(let i=0;i<42*120;i++)recoveryStep(incident,-4+(i%2)*.2,1/120);
 expect(incident.recovery!.work).toBeGreaterThan(SALVAGE_SECONDS);
});
it('rewards actual progress and resumes from a saved incident',()=>{
 const incident=scene();
 for(let i=0;i<30;i++)recoveryStep(incident,-15+i*.3,1);
 expect(incident.recovery!.work).toBe(0);
 const restored=structuredClone(incident);
 expect(validRecovery(restored.recovery)).toBe(true);
 expect(recoveryStep(restored,-7,19)).toBeGreaterThan(0);
 expect(validRecovery({...restored.recovery,work:NaN})).toBe(false);
});

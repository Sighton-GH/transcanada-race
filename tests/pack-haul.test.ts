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
import {advanceHitches,segments,validHitches} from '../src/vehicles/traffic-rigs';
import {getVehicleDefinition,createVehicleState} from '../src/vehicles';
it('preserves drawbar endpoints on a double trailer',()=>{
 const def=getVehicleDefinition('traffic-btrain'),v=createVehicleState(def);
 v.speedMps=16;v.yawRate=.1;advanceHitches(def,v,1/120);
 const p=segments(def,0,[0,.1,-.1,.05,-.18,.03]);
 for(let i=1;i<p.length;i++){
  const a=p[i-1],b=p[i];
  expect(a.x-Math.sin(a.angle)*a.length/2).toBeCloseTo(b.x+Math.sin(b.angle)*b.length/2);
 }
 expect(validHitches([NaN,0,1,2])).toBe(false);
});

import {it,expect} from 'vitest';
import {scatter,sweep,rubble} from '../src/world/scene-rubble';
it.each(['glass','brick'] as const)('bounds %s fragments and drag',kind=>{
 const p={x:0,y:0,z:0};
 for(let i=0;i<20;i++)scatter(p,{...p,z:1},kind,24);
 expect(rubble.length).toBe(96);
 expect(sweep(p,0,30,.01,2)).toBeLessThanOrEqual(1.6);
 rubble.length=0;
});

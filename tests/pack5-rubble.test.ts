import {it,expect} from 'vitest';
import {scatter,sweep,rubble} from '../src/world/scene-rubble';
it.each(['glass','brick'] as const)('bounds %s fragments and drag',kind=>{
 const p={x:0,y:0,z:0};
 for(let i=0;i<20;i++)scatter(p,{...p,z:1},kind,24);
 expect(rubble.length).toBe(96);
 expect(sweep(p,0,30,.01,2)).toBeLessThanOrEqual(1.6);
 rubble.length=0;
});
it('budgets ground queries and settles shards on a raised deck',()=>{
 rubble.length=0;
 const p={x:0,y:5,z:0};
 scatter(p,{x:1,y:0,z:0},'glass',22);
 for(let i=0;i<360;i++){
  let calls=0;
  sweep(p,0,0,1/120,3,()=>{calls++;return 4});
  expect(calls).toBeLessThanOrEqual(4);
 }
 for(const shard of rubble){expect(shard.y).toBe(4);expect(shard.vy).toBe(0)}
 rubble.length=0;
});

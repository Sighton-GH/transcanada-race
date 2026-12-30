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
it('drops chips under the eaves to the ground, and never lifts them on to the roof',()=>{
 rubble.length=0;
 const p={x:0,y:1.2,z:0},levels=[0,2.1,3.4,4.9];
 // As the game looks: down from .6 m above the piece (PhysicsWorld.debrisFloor).
 scatter(p,{x:1,y:0,z:0},'stucco',22);let top=0;
 for(let i=0;i<360;i++){sweep(p,0,0,1/120,3,(_x,_z,y)=>Math.max(...levels.filter(l=>l<=y+.6)));top=Math.max(top,...rubble.map(r=>r.y));}
 expect(top).toBeLessThan(1.6);for(const chip of rubble)expect(chip.y).toBe(0);
 rubble.length=0;
});

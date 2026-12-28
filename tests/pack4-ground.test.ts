import {it,expect} from 'vitest';
import {ditch,budget} from '../src/world/close-ground';
it('grades both banks to a flat invert',()=>{
  expect(ditch(3)).toBe(ditch(3.6));
  expect(ditch(3)).toBeLessThan(ditch(1));
  expect(ditch(6)).toBe(0);
});
it('orders all six budgets',()=>{for(const a of Object.values(budget))expect(a).toEqual([...a].sort((x,y)=>x-y));});
import {ledgeShapes} from '../src/world/rock-pieces';
import {setGroundTier,groundTier,pack4} from '../src/trials/pack-4';
it('keeps a buried ring below every ledge',()=>{
 for(const shape of ledgeShapes)for(let i=1;i<12;i+=3)expect(shape[i]).toBeLessThan(shape[i+12]);
});
it('tracks graphics changes unless overridden',()=>{
 const prev=pack4.density,old=groundTier();
 try{pack4.density='now';setGroundTier(5);expect(groundTier()).toBe(5);pack4.density='b';expect(groundTier()).toBe(1);}
 finally{pack4.density=prev;setGroundTier(old);}
});
import {segmentBudget} from '../src/world/close-ground';
it('does not spend the next hundred metres on the first cut',()=>{
 const spend=segmentBudget(50,220,100);
 expect(spend(60,50)).toBe(true);
 expect(spend(99,2)).toBe(false);
 expect(spend(110,100)).toBe(true);
 expect(spend(200,21)).toBe(false);
});
import {allocation} from '../src/world/ground-budget';
it('bounds roots and terrain together on partial sections at all six levels',()=>{
 for(const rates of Object.values(budget))for(const rate of rates){
   const {roots,terrain}=allocation(rate);
   expect(roots+terrain).toBe(rate);
   expect(Math.floor(roots*.37)+Math.floor(terrain*.37)).toBeLessThanOrEqual(Math.floor(rate*.37));
 }
});
import {ledgeFaces} from '../src/world/rock-pieces';
it('uses opposite directions at every closed ledge edge',()=>{
 const directed=new Set<number>();
 for(let j=0;j<ledgeFaces.length;j+=3)for(let k=0;k<3;k++)
   directed.add(8*ledgeFaces[j+k]+ledgeFaces[j+(k+1)%3]);
 expect(directed.size).toBe(36);
 for(const e of directed)expect(directed.has(8*(e%8)+(e>>3))).toBe(true);
});

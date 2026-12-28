import {it,expect} from 'vitest';
import {ditch} from '../src/world/close-ground';
import {GROUND_BUDGET} from '../src/world/ground-budget';
it('grades both banks to a flat invert',()=>{
  expect(ditch(3)).toBe(ditch(3.6));
  expect(ditch(3)).toBeLessThan(ditch(1));
  expect(ditch(6)).toBe(0);
});
it('orders all six budgets, and Minimum gets none',()=>{expect(GROUND_BUDGET).toHaveLength(6);expect(GROUND_BUDGET[0]).toBe(0);expect(GROUND_BUDGET).toEqual([...GROUND_BUDGET].sort((x,y)=>x-y));});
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
import {segmentBudget} from '../src/world/ground-budget';
it('does not spend the next hundred metres on the first cut',()=>{
 const spend=segmentBudget(50,220,100);
 expect(spend(60,50)).toBe(true);
 expect(spend(99,2)).toBe(false);
 expect(spend(110,100)).toBe(true);
 expect(spend(200,21)).toBe(false);
});
import {allocation} from '../src/world/ground-budget';
it('bounds roots and terrain together on partial sections at all six levels',()=>{
 for(const rate of GROUND_BUDGET){
   const {roots,terrain}=allocation(rate);
   expect(roots+terrain).toBe(rate);
   expect(Math.floor(roots*.37)+Math.floor(terrain*.37)).toBeLessThanOrEqual(Math.floor(rate*.37));
 }
});
import {ledgeFaces} from '../src/world/rock-pieces';
it('closes every block of rock but for its buried underside, all sides facing out',()=>{
 const directed=new Set<number>();
 for(const quad of ledgeFaces)quad.forEach((c,k)=>directed.add(8*c+quad[(k+1)%4]!));
 expect(directed.size).toBe(20);
 for(const e of directed){const a=e>>3,b=e%8;if(a>3||b>3)expect(directed.has(8*b+a)).toBe(true);}
});
import {closeGround} from '../src/world/close-ground';
import type {WorldRoute} from '../src/world/route';
import type {LandUse} from '../src/world/land-use';
it('leaves the seam between two tiles as it is, so that neighbours with other budgets still meet',()=>{
 // A 45 degree bank beside a straight road, 100 m long, in squares of 10 m.
 const positions:number[]=[],indices:number[]=[],n=11;
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)positions.push(i*10,i*10,j*10);
 for(let i=0;i+1<n;i++)for(let j=0;j+1<n;j++){const a=i*n+j;indices.push(a,a+1,a+n,a+1,a+n+1,a+n);}
 const route={id:'none',length:100,sample:()=>({x:0,y:0,z:0,width:10,heading:0}),project:(x:number,z:number)=>({chainage:z,lateral:x,sample:{y:0,width:10,height:0}})} as unknown as WorldRoute;
 const use={at:()=>0,region:()=>'canyon',waterWithin:()=>false} as unknown as LandUse;
 const old=groundTier();
 const make=(tier:number)=>{
   setGroundTier(tier);
   const tile={mesh:{positions:Float32Array.from(positions),indices:Uint32Array.from(indices)},anchor:{x:0,y:0,z:0}} as unknown as Parameters<typeof closeGround>[0];
   closeGround(tile,route,use,0,100,(x,z)=>({chainage:z,beyond:x}),()=>true)?.();return tile.mesh;
 };
 try{
   const seam=(m:{positions:ArrayLike<number>})=>Array.from({length:m.positions.length/3},(_,i)=>i).filter(i=>m.positions[i*3+2]===0).map(i=>[m.positions[i*3],m.positions[i*3+1]]).sort((a,b)=>a[0]!-b[0]!);
   const high=make(3),top=make(5);
   expect(high.indices.length).toBeGreaterThan(indices.length);
   expect(seam(high)).toHaveLength(n);expect(seam(top)).toEqual(seam(high));
   expect(make(0).positions).toEqual(Float32Array.from(positions));
 }finally{setGroundTier(old);}
});

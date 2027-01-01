import {expect,it} from 'vitest';
import {appendRailRun,railRunSteps,type MedianRailKind,type RailRow} from '../src/world/median-rails';
for(const kind of ['cable','w-beam'] as const)it('ends '+kind+' at a post, and closes the end of every rail',()=>{
 const p:number[]=[],uv:number[]=[],f:number[]=[];
 appendRailRun(kind,[0,7].map(s=>({base:[0,0,s],chainage:s,across:[1,0]})),p,uv,f);
 expect(p.length*2).toBe(uv.length*3);
 // Faces that look straight along the run at either end: a post's side and the caps of the rails.
 const facing=(z:number)=>{let n=0;for(let k=0;k<f.length;k+=3)if([0,1,2].every(j=>Math.abs(p[f[k+j]!*3+2]!-z)<1e-6))n++;return n;};
 expect(facing(0)).toBeGreaterThan(3);expect(facing(7)).toBe(facing(0));
 const posts=new Set<number>();for(let i=0;i<p.length;i+=3)if(p[i+1]===-.3)posts.add(Math.round(p[i+2]!));
 expect(posts.has(0)).toBe(true);expect(posts.has(7)).toBe(true);
});
import {netSpan} from '../src/world/land-landmarks';
it('ends rock mesh at missing terrain and sharp drops',()=>{
 const p={x:0,y:0,z:0};
 expect(netSpan(p,{x:1,y:1,z:1})).toBe(true);
 expect(netSpan(p,{x:1,y:5,z:0})).toBe(false);
 expect(netSpan(p,{x:4,y:1,z:0})).toBe(false);
});
import {crossingClearance} from '../src/world/highway-structures';
it('uses the surveyed half width at neighbouring crossings',()=>{
 expect(crossingClearance(20,150)).toBe(22);
 expect(crossingClearance(80,40)).toBe(40);
});


for(const kind of ['cable','w-beam'] as const)for(const seam of [5,2.3,5.0000002])it(`keeps a continuous ${kind} identical across a terrain seam at ${seam}m`,()=>{
 const rows=[0,seam,12].map(chainage=>({chainage,base:[chainage*.04,0,chainage],across:[Math.cos(chainage*.01),Math.sin(chainage*.01)]} as RailRow));
 const run=(rows:RailRow[],continuity?:{preceding?:boolean;following?:boolean})=>{
  const p:number[]=[],u:number[]=[],i:number[]=[],s:number[]=[];
  for(const _ of railRunSteps(kind as MedianRailKind,rows,p,u,i,s,continuity)){/* drain */}
  const key=(indices:number[])=>Array.from({length:indices.length/3},(_,k)=>indices.slice(3*k,3*k+3).map(v=>p.slice(v*3,v*3+3).map(n=>Math.round(n*1e5)).join(',')).sort().join(':'));
  return {visual:key(i),collision:key(s)};
 };
 const whole=run(rows),a=run(rows.slice(0,2),{following:true}),b=run(rows.slice(1),{preceding:true});
 expect([...a.visual,...b.visual].sort()).toEqual(whole.visual.sort());
 expect([...a.collision,...b.collision].sort()).toEqual(whole.collision.sort());
});

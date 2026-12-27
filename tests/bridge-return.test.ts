import {it,expect} from 'vitest';
import {brokenReturns,clearReturns,widenSpans} from '../src/world/bridge-return';
const span=()=>[false,false,true,true,false,false].map((bridge,i)=>({bridge,u:5*i}));
it('finds a gap touching the deck',()=>expect(brokenReturns(span(),[false,true,false,true,true,true])).toEqual([2]));
it('extends only one row',()=>{const r=span();widenSpans(r);expect(r.map(q=>q.bridge)).toEqual([false,true,true,true,true,false]);});
it('moves beyond obstructed footing',()=>{
 const rows=span().map(r=>({...r,hideAll:false,beside:false}));
 clearReturns(rows,i=>i===1);
 expect(rows.map(r=>r.bridge)).toEqual([true,true,true,true,false,false]);
});
import {linkGroundChains} from '../src/world/road-link-meshes';
import type {GroupPlan} from '../src/world/road-links';
it('joins both banks exactly at their respective deck edges',()=>{
 const rows=span().map(r=>({...r,x:r.u,z:0,y:10,nx:0,nz:1,left:-2,right:2,tilt:0}));
 const chains=linkGroundChains({links:[{spec:{kind:'road'},rows}]} as unknown as GroupPlan);
 expect(chains.map(c=>[c.rows[0].lx,c.rows.at(-1)?.lx])).toEqual([[0,10],[10,15],[15,25]]);
});
it('extends through two separate obstacles',()=>{
 const rows=Array.from({length:12},(_,i)=>({u:i*4,bridge:i>=4&&i<=6,beside:false,hideAll:false}));
 clearReturns(rows,i=>i===2||i===9);
 expect(rows.filter(r=>r.bridge).length).toBe(10);
});
import {blockedBay} from '../src/world/bridge-return';
it('finds a crossing halfway between two clean stations',()=>{
 const rows=span();
 const blocked=(i:number)=>blockedBay(rows,i,(j,t)=>Math.abs(rows[i].u+(rows[j].u-rows[i].u)*t-7.5)<.4);
 expect(rows.map((_,i)=>blocked(i))).toEqual([false,true,true,false,false,false]);
});

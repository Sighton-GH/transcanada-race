import {expect,it} from 'vitest';
import {repairHeights} from '../scripts/leg-guard.mjs';
import {differences} from '../scripts/route-parity.mjs';
it('interpolates missing terrain at station spacing',()=>{
 const road=[[45,0,10],[45,.001,null],[45,.002,20]];
 expect(repairHeights(road)).toBe(1);expect(road[1][2]).toBe(15);
});
it('extends a short border without inventing a valley',()=>{
 const road=[[45,0,null],[45,.001,98],[45,.002,null]];
 repairHeights(road);expect(road.map(p=>p[2])).toEqual([98,98,98]);
});
it('rejects unsourced heights',()=>expect(()=>repairHeights([[45,0,null]])).toThrow());
it.each([3000,300000])('handles a %i m leg in linear space',length=>{
 const p=Array.from({length:length/10+1},(_,i)=>[45+i/11120,0,i%5?null:15]);
 repairHeights(p);expect(p.every(q=>q[2]===15)).toBe(true);
});
it('notices one changed building among 5000',()=>{
 const a=Object.fromEntries(Array.from({length:5000},(_,i)=>['house'+i,'a']));
 expect(differences(a,{...a,house472:'b'})).toEqual(['house472']);
});

import {expect,it} from 'vitest';
import {outline,duplicates} from '../src/world/outline.mjs';
const box=(x:number)=>outline([{x,z:0},{x:x+10,z:0},{x:x+10,z:5},{x,z:5}]);
it('rejects duplicate sources',()=>expect(duplicates(box(0),box(2))).toBe(true));
it('keeps terraced neighbours',()=>expect(duplicates(box(0),box(10))).toBe(false));
import {overlap} from '../src/world/outline.mjs';
it('integrates thin diagonal intersections',()=>{
 const a=outline([{x:0,z:0},{x:1,z:0},{x:101,z:100},{x:100,z:100}]);
 expect(overlap(a,a)).toBeCloseTo(1);
 expect(overlap(box(0),box(4))).toBeCloseTo(.6);
});

import {OutlineIndex} from '../src/world/outline.mjs';
it('retains exact duplicate decisions including outlines spanning multiple negative grid cells',()=>{
 const index=new OutlineIndex(), seen:ReturnType<typeof outline>[]=[];
 const rectangle=(x:number,z:number,w:number,h:number)=>outline([{x,z},{x:x+w,z},{x:x+w,z:z+h},{x,z:z+h}]);
 for(const p of [rectangle(-80,-80,150,150),rectangle(-82,-82,150,150),rectangle(-300,-300,80,80),rectangle(70,70,20,20),rectangle(-3,63,4,8),rectangle(300,300,2,2),rectangle(301,300,2,2)]){
   const expected=seen.some(q=>duplicates(p,q));
   expect(index.hasDuplicate(p)).toBe(expected);
   const candidates=[...index.candidates(p)];expect(new Set(candidates).size).toBe(candidates.length);
   if(!expected){seen.push(p);index.add(p);}
 }
});

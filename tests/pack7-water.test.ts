import {it,expect} from 'vitest';
import {riverProfile,bankCut} from '../src/world/river-bank';
it('levels lakes',()=>expect(riverProfile([9,10,11],true)).toEqual([10,10,10]));
it('never climbs downstream',()=>{
 const p=riverProfile([45,44,10,17,2],false);
 expect(p.every((y,i)=>!i||y<=p[i-1])).toBe(true);
});
it('finds outline from either side',()=>expect(bankCut(x=>x<2,4,0,-4,0)).toBeCloseTo(.5));

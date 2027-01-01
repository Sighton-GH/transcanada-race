import {it,expect} from 'vitest';
import {riverProfile,bankCut} from '../src/world/river-bank';
it('levels lakes',()=>expect(riverProfile([9,10,11],true)).toEqual([10,10,10]));
it('never climbs downstream',()=>{
 const p=riverProfile([45,44,10,17,2],false);
 expect(p.every((y,i)=>!i||y<=p[i-1])).toBe(true);
});
it('finds outline from either side',()=>expect(bankCut(x=>x<2,4,0,-4,0)).toBeCloseTo(.5));

it('keeps the shipped wide Fraser reach near Hope within the source compiler grade cap',async()=>{
 const {courseAt}=await import('../src/world/water-course');
 const ask=courseAt('nrn-bc-hope-offline-v1');
 const p=ask((132363+132322)/2,(3751.5+3705)/2,undefined,true);
 expect(p).toBeDefined();expect(p!.kind).toBe(1);expect(p!.width).toBeGreaterThan(90);
 expect(p!.grade).toBeLessThanOrEqual(.0121);
});

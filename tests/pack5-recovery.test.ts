import {it,expect} from 'vitest';
import {recoveryOffset} from '../src/ai/incident';
it.each([3.5,4.8,5.8])('keeps a %d m load clear of the cab',l=>{
 expect(recoveryOffset(true,l)-l/2).toBeCloseTo(4.95);
 expect(l/2-recoveryOffset(false,l)).toBeLessThan(1.98);
});
import {towPath} from '../src/ai/incident';
it.each([false,true])('moves a load clear of the cab before drawing it back',lift=>{
 const p={x:0,z:0},start={x:.1,z:11,side:1,heading:0};
 for(let i=0;i<=100;i++){
  towPath(start,i/100,lift,4.7,2,p);
  if(p.z>0&&p.z<6.8)expect(p.x).toBeGreaterThan(2.25);
 }
 expect(p.z).toBeCloseTo(-recoveryOffset(lift,4.7));
});

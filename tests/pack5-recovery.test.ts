import {it,expect} from 'vitest';
import {DRIVES_ON,TOW,arrivalDelay,loadGrade,loadSeconds,towPath} from '../src/ai/incident';
it.each([[.1,11],[-1.5,-24],[2,3]])('draws a wreck that stands %d m aside and %d m along on to the bed without going through the cab',(x,z)=>{
 const p={x:0,z:0},start={x,z,side:x<0?-1:1,heading:0};let last={x,z};
 for(let i=0;i<=200;i++){
  towPath(start,i/200,4.7,2,p);
  if(p.z>0&&p.z<6.8&&i>40)expect(Math.abs(p.x)).toBeGreaterThan(2.25);
  // One even pull: no jump from one moment to the next.
  expect(Math.hypot(p.x-last.x,p.z-last.z)*200/loadSeconds(start)).toBeLessThan(5.5);last={...p};
 }
 expect(p.x).toBeCloseTo(0);expect(p.z).toBeCloseTo(-TOW.restM);
 expect(loadSeconds(start)).toBeGreaterThanOrEqual(14);
});
it('follows truck pitch',()=>expect(loadGrade({x:-Math.sin(.04),y:0,z:0,w:Math.cos(.04)})).toBeCloseTo(.08));
it('sends a tow truck for a wreck only, not for a car that can drive on',()=>{
 expect(arrivalDelay(3,DRIVES_ON)).toBe(Infinity);expect(arrivalDelay(3,.3)).toBeLessThan(60);expect(arrivalDelay(0,.02)).toBeLessThan(10);
});

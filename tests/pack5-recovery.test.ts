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
import {liftAngle,loadGrade} from '../src/ai/incident';
it.each([false,true])('trails a right turn and straightens after it',damped=>{
 const yaw=liftAngle(0,.32,7,5,2.8,.1,damped);
 expect(yaw).toBeLessThan(0);
 expect(liftAngle(yaw,0,7,5,2.8,.1,damped)).toBeGreaterThan(yaw);
});
it('follows truck pitch',()=>expect(loadGrade({x:-Math.sin(.04),y:0,z:0,w:Math.cos(.04)})).toBeCloseTo(.08));
import {liftedCentre,liftedPitch} from '../src/ai/incident';
it.each([.39,.5,.62])('keeps rear axle seated across weight splits of %d',share=>{
 const pitch=liftedPitch(0,.64,-.08,2.7);
 const y=liftedCentre(share,.64,-.08);
 expect(y-2.7*share*Math.sin(pitch)).toBeCloseTo(-.08);
 expect(y+2.7*(1-share)*Math.sin(pitch)).toBeCloseTo(.64);
});

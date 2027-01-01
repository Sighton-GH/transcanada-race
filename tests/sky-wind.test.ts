/** The clouds go where the weather's wind takes them, as the rain and the trees already do (src/render/look/sky-dome.ts). */
import {describe,expect,it} from 'vitest';
import {CLOUD_DRIFT_MPS,CLOUD_WIND_SHARE,cloudDriftStep} from '../src/render/look/sky-dome';

/** A second of clouds, in steps of a frame. */
const second=(windMps:number,steps=60)=>{let drift={x:0,z:0};for(let i=0;i<steps;i++)drift=cloudDriftStep(drift,windMps,1/steps);return drift};

describe('the wind carries the clouds',()=>{
 it('takes the same share of it that the rain takes',()=>{
  const calm=second(0),gale=second(12);
  expect(calm.x).toBeCloseTo(CLOUD_DRIFT_MPS.x,3);expect(calm.z).toBeCloseTo(CLOUD_DRIFT_MPS.z,3);
  expect(gale.x).toBeCloseTo(CLOUD_DRIFT_MPS.x+12*CLOUD_WIND_SHARE.x,3);
  expect(gale.z).toBeCloseTo(CLOUD_DRIFT_MPS.z+12*CLOUD_WIND_SHARE.z,3);
  expect(gale.x).toBeGreaterThan(calm.x+4);
 });
 it('steps the same way whatever the step is, so a wind that ramps never jerks them',()=>{
  let many={x:0,z:0};for(let i=0;i<25;i++)many=cloudDriftStep(many,7,.01);
  const once=cloudDriftStep({x:0,z:0},7,.25);
  expect(many.x).toBeCloseTo(once.x,9);expect(many.z).toBeCloseTo(once.z,9);
 });
 it('ignores a wind or a step it cannot use, and a long one cannot throw them',()=>{
  const bad=cloudDriftStep({x:1,z:2},Number.NaN,.5);
  expect(bad.x).toBeCloseTo(1+CLOUD_DRIFT_MPS.x*.5,9);expect(bad.z).toBeCloseTo(2+CLOUD_DRIFT_MPS.z*.5,9);
  const long=cloudDriftStep({x:0,z:0},5,600);
  expect(long.x).toBeCloseTo(CLOUD_DRIFT_MPS.x+5*CLOUD_WIND_SHARE.x,9);
 });
});

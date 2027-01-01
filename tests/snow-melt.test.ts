/** Lying snow settles in while it snows and melts away after, instead of coming and going with the shower (src/render/snow-cover.ts). */
import {describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {SNOW_MELT_PER_S,SNOW_SETTLE_PER_S,SnowCover} from '../src/render/snow-cover';

const cover=()=>{const scene=new Scene(new NullEngine()),snow=new SnowCover();snow.setLook('winter');return {scene,snow};};
/** Runs the cover for `seconds` in frames of `step`, at a shower of `share`, and gives what lies. */
const run=(snow:SnowCover,share:number,seconds:number,step=.1)=>{for(let t=0;t<seconds-1e-9;t+=step)snow.setFallen(share,step);return snow.amount;};

describe('snow on the ground',()=>{
 it('settles in over a few seconds of a shower',()=>{
  const {scene,snow}=cover();
  expect(snow.amount).toBe(0);
  run(snow,.9,.5);expect(snow.amount).toBeGreaterThan(.1);expect(snow.amount).toBeLessThan(.3);
  run(snow,.9,3);expect(snow.amount).toBeCloseTo(.9,6);
  scene.dispose();
 });
 it('stays white for a while after the shower stops, and then melts',()=>{
  const {scene,snow}=cover();
  run(snow,.9,4);expect(snow.amount).toBeCloseTo(.9,6);
  run(snow,0,10);expect(snow.amount).toBeGreaterThan(.75);
  run(snow,0,50);expect(snow.amount).toBeGreaterThan(.1);expect(snow.amount).toBeLessThan(.45);
  run(snow,0,60);expect(snow.amount).toBe(0);
  scene.dispose();
 });
 it('lies at once where no step is given, and a share it cannot use is no snow',()=>{
  const {scene,snow}=cover();
  snow.setFallen(.6);expect(snow.amount).toBeCloseTo(.6);
  snow.setFallen(Number.NaN,.1);expect(snow.amount).toBeCloseTo(.6);
  snow.setFallen(.3,0);expect(snow.amount).toBeCloseTo(.3);
  expect(SNOW_SETTLE_PER_S).toBeGreaterThan(SNOW_MELT_PER_S*10);
  scene.dispose();
 });
});

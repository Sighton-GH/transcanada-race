import {expect,it} from 'vitest';
import {absorb,travel} from '../src/vehicles/crumple';
import type {VehicleDefinition,VehicleState} from '../src/vehicles/types';
it.each(['a','b'] as const)('bounds the 330 km/h 30 degree contact in %s',mode=>{
 for(const massKg of [1350,2050]){
  const def={lengthM:4.6,widthM:1.9,massKg} as VehicleDefinition,state={elapsedS:0} as VehicleState;
  let v=330/3.6*Math.sin(Math.PI/6);
  for(let i=0;i<20;i++){const next=absorb(state,def,'left',v,1/120,mode);expect(next).toBeLessThanOrEqual(v);v=next}
  expect(state.collapse!.left).toBeLessThanOrEqual(travel(def,'left'));expect(v).toBe(0);
 }
});

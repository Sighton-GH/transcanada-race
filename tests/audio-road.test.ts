import {describe,it,expect} from 'vitest';
import {createVehicleState} from '../src/vehicles';
import {collector,presence} from '../src/audio/timbre';
import {axleDelay,scrub,wheelSlip,rolling} from '../src/audio/road';
import {habitat} from '../src/audio/surroundings';

describe('drive sound controls',()=>{
 it('preserves firing sequence length and lets a steady pedal recede',()=>{
  for(const n of [2,4,6,8,16]){
   const offsets=collector(n);
   expect(offsets).toHaveLength(n);
   expect(new Set(offsets).size).toBeGreaterThan(1);
  }
  expect(presence(28,.18,1)).toBeLessThan(presence(28,.9,0)/10);
  expect(presence(28,.9,1)).toBeLessThan(presence(28,.9,0));
 });
 it('combines contact power and falls back to aggregate replay slip',()=>{
  const w=createVehicleState('atlas-v16').wheels.frontLeft;
  w.slipRatio=-1;w.grounded=false;expect(wheelSlip(w)).toBe(0);
  w.grounded=true;expect(wheelSlip(w)).toBeCloseTo(.3);
  expect(scrub([.3,0,0,0],0,25).squeal).toBeCloseTo(scrub(undefined,.3,25).squeal/2);
 });
 it('spaces axle knocks in seconds and changes spray and colour with surface',()=>{
  expect(axleDelay(2.8,28)).toBeCloseTo(.1);
  const dry={wheelbase:2.8,bridge:false,contact:1,gravel:0,strip:0,wet:0,snow:0};
  const road=rolling(28,0,dry);
  expect(rolling(28,1,dry).spray).toBeGreaterThan(road.spray);
  expect(rolling(28,0,{...dry,snow:1}).hz).toBeLessThan(road.hz);
  expect(rolling(28,0,{...dry,gravel:1}).hz).toBeGreaterThan(road.hz);
  expect(rolling(0,0,{...dry,strip:1}).strip).toBe(0);
 });
 it('keeps woodland calls out of towns, night and winter',()=>{
  expect(habitat('forest','forest',8,false).birds).toBe(1);
  expect(habitat('forest','town',8,false).birds).toBe(0);
  expect(habitat('forest','forest',1,false).birds).toBe(0);
  expect(habitat('forest','forest',8,true).birds).toBe(0);
 });
});

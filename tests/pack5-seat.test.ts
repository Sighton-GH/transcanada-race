import {expect,it} from 'vitest';
import {releaseHands} from '../src/render/driver-motion';
import {panelWarning} from '../src/render/instrument-panel';
import type {VehicleState} from '../src/vehicles';
import {RACE_LEGS} from '../src/race/legs';
import {warningDistance} from '../src/ai/police-tactics';
it('releases and takes the wheel again',()=>expect([-.1,.2,3].map(releaseHands)).toEqual([0,1,0]));
it('prioritises heat over coolant',()=>expect(panelWarning({temperatureC:133,collapse:{coolant:.1}} as VehicleState,30)).toBe('HOT'));
it.each(RACE_LEGS)('keeps stopping distance on $id',leg=>{
 for(const speed of [40,110,200,330]){
  const v=speed/3.6;
  expect(warningDistance(v,leg.road==='two-way'?.4:.6)).toBeGreaterThan(v*2+v*v/10);
 }
});
import {radiatorLeak} from '../src/render/crash-effects';
it('vents while damaged, runs dry, then resets on repair',()=>{
 const state={damage:{cooling:0},collapse:{front:.6,coolant:.5}} as VehicleState;
 expect(radiatorLeak(state)).toBeGreaterThan(.7);
 expect(panelWarning(state,60)).toBe('WHEEL');
 state.collapse!.coolant=0;
 expect(radiatorLeak(state)).toBe(0);
 expect(panelWarning(state,60)).toBe('COOLANT');
 delete state.collapse;
 expect(panelWarning(state,60)).toBe('');
});

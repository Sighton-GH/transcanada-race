import {expect,it} from 'vitest';
import {createVehicleState,validateVehicleState} from '../src/vehicles/state';
import {captureVehiclePresentation} from '../src/render/replay-vehicle';
import {models} from '../src/vehicles/traffic-rigs';
it('keeps a snapshot of world-space debris without requiring it in old saves',()=>{
 const state=createVehicleState(models.semi);
 expect(validateVehicleState(state)).toBe(true);
 const loose=state.damage.loose=new Array(42).fill(0);
 loose[0]=128;loose[6]=1;
 const frame=captureVehiclePresentation(state);
 loose[0]=130;
 expect(frame.damage.loose?.[0]).toBe(128);
 expect(validateVehicleState(state)).toBe(true);
 loose.pop();
 expect(validateVehicleState(state)).toBe(false);
});

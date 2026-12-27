import { expect,it } from 'vitest';
import { panelWarning } from '../src/render/instrument-panel';
import { createVehicleState, VEHICLES } from '../src/vehicles';
it('prioritises brake and temperature alerts over the reserve light',()=>{
 const s=createVehicleState(VEHICLES[0]!);
 expect(panelWarning(s,8)).toBe('LOW');
 s.temperatureC=125; expect(panelWarning(s,8)).toBe('HOT');
 s.brakeTemperatureC=600; expect(panelWarning(s,8)).toBe('BRAKES');
});

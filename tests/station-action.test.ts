// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { stationActionWords } from '../src/ui/station-action';
import { GameUI } from '../src/ui/interface';
import { VEHICLES, createVehicleState } from '../src/vehicles';

// The game words the station action by drivetrain elsewhere ("the car charges" or "the car fills up"), so
// the button and the pause tile say the same thing for the same car.
const PETROL = 'atlas-v16', ELECTRIC = VEHICLES.find(v => v.propulsion === 'electric')!.id;
const can = { canResume: true, canRestore: true, canSave: true };

describe('the station action', () => {
  it('fills a car up and charges an electric one', () => {
    expect(stationActionWords(false)).toEqual({ button: 'Fill up here', tile: 'Fill up at this station' });
    expect(stationActionWords(true)).toEqual({ button: 'Charge here', tile: 'Charge at this station' });
  });
  it('says charge in the pause menu for an electric car, and fill up for a petrol one', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const ui = new GameUI(() => undefined), tile = () => document.querySelector('.pause-actions [data-action="station-service"]')!.textContent;
    ui.pause('Paused', { ...can, vehicle: createVehicleState(ELECTRIC) }); expect(tile()).toBe('Charge at this station');
    ui.pause('Paused', { ...can, vehicle: createVehicleState(PETROL) }); expect(tile()).toBe('Fill up at this station');
    ui.dispose();
  });
});

// @vitest-environment node
// D33 is a documented gap: only a few stops sell a charge, and the last one is far short of Banff. Where no stop ahead
// sells the car's energy, the HUD says so and names the truck, rather than showing nothing at all.
import { describe, expect, it } from 'vitest';
import { FuelStop, NO_CHARGER_AHEAD } from '../src/app/fuel-stop';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import type { FuelStation } from '../src/world/fuel-stations';

const station = (id: string, chainageM: number, services: FuelStation['services']): FuelStation => ({ id, chainageM, exit: '', place: id, services, status: 'modelled', evidence: 'test' });
const stations = [station('fuel-only', 10_000, ['fuel']), station('both', 60_000, ['fuel', 'electric'])];
const car = (propulsion: 'electric' | 'combustion' | 'hybrid') => createVehicleState(VEHICLES.find(vehicle => vehicle.propulsion === propulsion)!);

describe('the next stop that sells this car’s energy', () => {
  it('names the truck for an electric car with no charger ahead', () => {
    const stop = new FuelStop(stations);
    expect(stop.hint(car('electric'), 60_500)).toBe(NO_CHARGER_AHEAD);
    expect(NO_CHARGER_AHEAD).toMatch(/CHARGING TRUCK/);
    expect(NO_CHARGER_AHEAD).not.toMatch(/\$/);
  });
  it('is not at a stop that sells no charge, so it is told to pull in where it can charge', () => {
    // station() asks for the car's own energy, so a fuel-only stop is not a stop for an electric car at all: the
    // player is told to pull in somewhere that sells a charge instead of being offered a fill that cannot happen.
    const stop = new FuelStop(stations);
    expect(stop.station(car('electric'), { chainage: 10_000, lateral: 0, sample: { width: 10 } as never })).toBeNull();
  });
  it('still shows the charger it can reach', () => {
    const stop = new FuelStop(stations);
    expect(stop.hint(car('electric'), 10_000)).toMatch(/^CHARGER 50 KM · BOTH$/);
  });
  it('says nothing for a combustion car past the last fuel stop', () => {
    const stop = new FuelStop(stations);
    expect(stop.hint(car('combustion'), 60_500)).toBeNull();
  });
});

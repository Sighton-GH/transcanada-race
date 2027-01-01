import { describe, expect, it } from 'vitest';
import { fieldPaceOrder, fieldVehicleIds, racePaceMps, stageRangeKm } from '../src/ai/field-pace';
import { VEHICLES, getVehicleDefinition } from '../src/vehicles';

/** The field a player's car races (D39): cars near it in stage pace, never cars it cannot race with. */
describe('the field is drawn around the player car', () => {
  const ids = VEHICLES.map(car => car.id);

  it('gives fifteen rivals from the roster, always including the player car', () => {
    for (const id of ids) {
      const field = fieldVehicleIds(id);
      expect(field, id).toHaveLength(15);
      expect(field.every(car => ids.includes(car)), id).toBe(true);
      expect(field, id).toContain(id);
    }
  });

  it('keeps every rival inside the five-car window around the player car', () => {
    const order = fieldPaceOrder(ids);
    for (const id of ids) {
      const at = order.indexOf(id), field = fieldVehicleIds(id), band = order.slice(Math.max(0, at - 2), Math.max(0, at - 2) + 5);
      // The window slides inside the roster at either end, so a rival is always one of the five cars nearest the player's.
      const near = order.filter((_, index) => Math.abs(index - at) <= 4).slice(0, 5);
      for (const car of field) expect(band.includes(car) || near.includes(car), `${id} vs ${car}`).toBe(true);
    }
  });

  it('pairs the electric cars with the cars that stop as often as they do', () => {
    for (const id of ['aurora-e', 'vesper-e']) {
      const field = fieldVehicleIds(id), pace = racePaceMps(getVehicleDefinition(id));
      for (const car of field) expect(Math.abs(racePaceMps(getVehicleDefinition(car)) - pace) / pace, `${id} vs ${car}`).toBeLessThan(.06);
    }
  });

  it('rates a car by the range it can hold, so a big tank is not mistaken for a fast car', () => {
    expect(stageRangeKm(getVehicleDefinition('aurora-e'))).toBeGreaterThan(90);
    expect(stageRangeKm(getVehicleDefinition('kestrel-918'))).toBeGreaterThan(200);
    // Every car can hold a sensible race pace, none is rated at zero or above its own top speed.
    for (const car of VEHICLES) {
      const pace = racePaceMps(car);
      expect(pace, car.id).toBeGreaterThan(30);
      expect(pace, car.id).toBeLessThanOrEqual(car.stockTopSpeedMps + 1e-9);
    }
  });
});

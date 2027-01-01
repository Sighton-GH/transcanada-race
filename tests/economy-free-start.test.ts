/**
 * G07/G14: the free start is for a driver who cannot pay, and the messages say what happened.
 * Found by the progression/economy hunt, 1 January 2027.
 */
import { describe, expect, it } from 'vitest';
import { CarUpkeep, FREE_FILL, serviceBudget } from '../src/app/service-bill';
import { createWallet } from '../src/race/wallet';
import { createVehicleState, getVehicleDefinition, requestService, stepVehicle, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleState } from '../src/vehicles';

const PETROL = 'atlas-v16';
const HYBRID = VEHICLES.find(v => v.propulsion === 'hybrid')!.id;

/** Runs a fill to its end as the game does: budget, physics step, bill. */
function fill(car: VehicleState, wallet: ReturnType<typeof createWallet>, mode: 'mobile' | 'stationary') {
  const upkeep = new CarUpkeep(), resource = getVehicleDefinition(car.definitionId).propulsion === 'electric' ? 'electric' as const : 'fuel' as const, news: string[] = [];
  const started = requestService(car, mode);
  for (let i = 0; i < 300 / dt && !['complete', 'cancelled'].includes(car.service.phase); i++) {
    const budget = serviceBudget(car, wallet);
    upkeep.before(car);
    stepVehicle(car, { throttle: 0, brake: 1, steer: 0 }, { service: { partnerPresent: true, resource, relativeSpeedMps: 0, distanceM: 0, atStation: mode === 'stationary', ...budget } });
    const line = upkeep.after(car, wallet); if (line) news.push(line);
  }
  return { started, news };
}

describe('the free start', () => {
  it('is not called free when the driver paid for part of it', () => {
    const def = getVehicleDefinition(PETROL), car = createVehicleState(PETROL), wallet = createWallet(100);
    car.fuelL = 0;
    const { news } = fill(car, wallet, 'stationary');
    // The free share is delivered and the wallet pays what it can: the message must say what was paid, not that it was free.
    expect(car.fuelL).toBeCloseTo(FREE_FILL * def.fuelCapacityL, 1);
    expect(wallet.credits).toBe(0);
    expect(news).toHaveLength(1);
    expect(news[0]).not.toMatch(/free/);
    expect(news[0]).toMatch(/^Out of money after \d+ litres for \$99\./);
  });
  it('is still free for a driver with nothing, and says so', () => {
    const def = getVehicleDefinition(PETROL), car = createVehicleState(PETROL), wallet = createWallet(0);
    car.fuelL = 0;
    const { news } = fill(car, wallet, 'stationary');
    expect(car.fuelL / def.fuelCapacityL).toBeCloseTo(FREE_FILL, 2);
    expect(wallet.spent).toBe(0);
    expect(news[0]).toMatch(/is free/);
  });
  it('does not start a fill for a hybrid whose tank is already full', () => {
    const def = getVehicleDefinition(HYBRID), car = createVehicleState(HYBRID);
    car.fuelL = def.fuelCapacityL; car.batteryKwh = def.batteryCapacityKwh * .4;
    expect(requestService(car, 'stationary')).toBe(false);
    expect(requestService(car, 'mobile')).toBe(false);
    expect(car.batteryKwh).toBeCloseTo(def.batteryCapacityKwh * .4, 6);
  });
  it('still fills a hybrid whose tank has room, and tops its battery with the tank', () => {
    const def = getVehicleDefinition(HYBRID), car = createVehicleState(HYBRID), wallet = createWallet(50_000);
    car.fuelL = def.fuelCapacityL * .5; car.batteryKwh = 0;
    const { started } = fill(car, wallet, 'stationary');
    expect(started).toBe(true);
    expect(car.fuelL).toBeCloseTo(def.fuelCapacityL, 1);
    expect(car.batteryKwh).toBeCloseTo(def.batteryCapacityKwh, 1);
  });
});

import { describe, expect, it } from 'vitest';
import { createVehicleState, VEHICLES, VEHICLE_FIXED_DT, stepVehicle } from '../src/vehicles';

/** A combustion car with a multi-speed automatic box, so the lift-off upshift rule has gears to climb. */
const car = VEHICLES.find(def => def.propulsion !== 'electric' && def.gearRatios.length >= 6)!;

/** Put the car in `gear` at `rpmFraction` of redline, as a driver finds it coming off a hard pull. */
function atSpeed(gear: number, rpmFraction: number) {
  const state = createVehicleState(car);
  state.assists.automaticGearbox = true; state.gear = gear; state.shiftCooldownS = 0;
  const ratio = state.tuning.finalDrive * car.finalDrive * car.gearRatios[gear - 1]!;
  state.speedMps = car.redlineRpm * rpmFraction * Math.PI / 30 * car.wheelRadiusM / ratio;
  return state;
}

describe('the automatic box does not upshift on the brakes', () => {
  it('holds its gear when the driver is on the brake at lift-off revs', () => {
    const state = atSpeed(3, 0.7); const before = state.gear;
    stepVehicle(state, { throttle: 0, brake: 1, steer: 0 }, { integrateMotion: false });
    expect(state.gear).toBe(before);
  });

  it('still upshifts on a plain lift-off, so the brake rule does not disable the schedule', () => {
    const state = atSpeed(3, 0.7); const before = state.gear;
    stepVehicle(state, { throttle: 0, brake: 0, steer: 0 }, { integrateMotion: false });
    expect(state.gear).toBe(before + 1);
  });

  it('does not climb gears while braking out of a full-throttle pull', () => {
    const state = createVehicleState(car); state.assists.automaticGearbox = true;
    for (let tick = 0; tick < Math.round(9 / VEHICLE_FIXED_DT); tick++) stepVehicle(state, { throttle: 1, brake: 0, steer: 0, performanceMode: true });
    expect(state.gear).toBeGreaterThan(2);
    const onTheBrakes = state.gear; let highest = onTheBrakes;
    for (let tick = 0; tick < Math.round(0.6 / VEHICLE_FIXED_DT); tick++) { stepVehicle(state, { throttle: 0, brake: 1, steer: 0 }); highest = Math.max(highest, state.gear); }
    expect(highest).toBe(onTheBrakes);
  });
});

// A locked wheel is sliding, and a sliding tyre keeps only a fraction of its side force. The lock already cost
// longitudinal grip (brakingForce in stepVehicle), but the lateral budget was untouched, so a car braking on the
// floor with ABS off turned *tighter* than the same car with ABS: from 80 km/h on full lock it swung 81 degrees
// of heading and 4.0 m sideways where the ABS car swung 39 degrees and 1.7 m, and it stopped shorter than its own
// straight-line locked stop. With ABS off the car should plough on: less rotation than ABS, and a longer stop.
import { describe, expect, it } from 'vitest';
import { createVehicleState, stepVehicle, VEHICLE_FIXED_DT } from '../src/vehicles';

/** Full pedal from 80 km/h with `steer`, ABS on or off: distance, heading turned, and how far it went sideways. */
function lockedStop(car: string, abs: boolean, steer: number) {
  const s = createVehicleState(car);
  s.speedMps = 80 / 3.6; s.gear = 5; s.assists.abs = abs;
  const dt = VEHICLE_FIXED_DT, start = { ...s.position };
  for (let i = 0; i < Math.round(8 / dt) && s.speedMps > 0.01; i++) stepVehicle(s, { throttle: 0, brake: 1, steer });
  return {
    distanceM: s.distanceM, headingDeg: Math.abs(s.heading) * 180 / Math.PI,
    sidewaysM: Math.hypot(s.position.x - start.x, s.position.z - start.z),
    stopped: s.speedMps <= 0.01,
  };
}

describe('a locked wheel does not steer', () => {
  for (const id of ['atlas-v16', 'northstar-rs', 'boreal-absolut']) {
    it(`${id}: ABS off turns less than ABS on, and stops longer`, () => {
      const abs = lockedStop(id, true, 1), locked = lockedStop(id, false, 1);
      expect(abs.stopped && locked.stopped, 'both runs stop').toBe(true);
      expect(locked.headingDeg, `locked ${locked.headingDeg.toFixed(0)} deg vs ABS ${abs.headingDeg.toFixed(0)} deg`)
        .toBeLessThan(abs.headingDeg);
      expect(locked.distanceM, `locked ${locked.distanceM.toFixed(1)} m vs ABS ${abs.distanceM.toFixed(1)} m`)
        .toBeGreaterThan(abs.distanceM);
    });
    it(`${id}: a straight locked stop is longer than a straight ABS stop`, () => {
      expect(lockedStop(id, false, 0).distanceM).toBeGreaterThan(lockedStop(id, true, 0).distanceM);
    });
  }
});

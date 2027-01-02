// A bent wheel pulls and shimmies the rack, but the rack still stops at its own lock
// (stepVehicle in src/vehicles/dynamics.ts). Before the clamp, a damaged car's pull was
// added after the speed-sensitive lock and went past it: 23.3% over lock at 130 km/h.
import { describe, expect, it } from 'vitest';
import { createVehicleState, getVehicleDefinition, stepVehicle } from '../src/vehicles';
import { steeringAssistFactor } from '../src/vehicles/dynamics';

describe('the steering rack stops at its lock, damaged or not', () => {
  for (const id of ['atlas-v16', 'northstar-rs'])
    for (const kmh of [0, 72, 130])
      for (const dir of [-1, 1])
        it(`${id} at ${kmh} km/h, full ${dir < 0 ? 'left' : 'right'} lock, left wheels bent`, () => {
          const def = getVehicleDefinition(id);
          const state = createVehicleState(id);
          state.speedMps = kmh / 3.6;
          // Every left wheel bent: the strongest pull limp.ts allows (0.03 rad).
          state.damage = { ...state.damage, wheels: { frontLeft: 1, frontRight: 0, rearLeft: 1, rearRight: 0 } };
          const lock = def.maxSteerRad * (state.assists.steering ? steeringAssistFactor(state.speedMps) : 1);
          for (let step = 0; step < 240; step++) stepVehicle(state, { throttle: 0, brake: 0, steer: dir }, { integrateMotion: false });
          expect(Math.abs(state.steeringAngleRad)).toBeLessThanOrEqual(lock + 1e-9);
          // The rack still reaches near its lock, so the car can be steered.
          expect(Math.abs(state.steeringAngleRad)).toBeGreaterThan(lock * 0.5);
        });
});

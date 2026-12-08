import { describe, expect, it } from 'vitest';
import { createVehicleState, getVehicleDefinition, NPC_VEHICLES, stepVehicle, VEHICLES } from '../src/vehicles';

describe('load-sensitive tyre and combined-slip traction behavior', () => {
  it('does not create a static yaw moment solely from unequal axle loads during small straight sideslip', () => {
    for (const def of [...VEHICLES, ...NPC_VEHICLES]) {
      const state = createVehicleState(def); state.speedMps = 60; state.lateralSpeedMps = 0.1; state.assists.stability = false;
      const result = stepVehicle(state, { throttle: 0, brake: 0, steer: 0 }, { integrateMotion: false });
      const front = result.wheelForces.filter(w => w.id.startsWith('front'));
      const rear = result.wheelForces.filter(w => w.id.startsWith('rear'));
      const frontLoad = front.reduce((sum, w) => sum + w.forceLocalN.y, 0);
      const rearLoad = rear.reduce((sum, w) => sum + w.forceLocalN.y, 0);
      const frontLateral = front.reduce((sum, w) => sum + w.forceLocalN.x, 0);
      const rearLateral = rear.reduce((sum, w) => sum + w.forceLocalN.x, 0);
      expect(result.lateralForceN, def.id).toBeLessThan(0);
      expect(frontLateral / frontLoad, def.id).toBeCloseTo(rearLateral / rearLoad, 10);
      expect(Math.abs(result.yawTorqueNm), def.id).toBeLessThan(1e-7);
    }
  });
  it('reduces requested drive torque to retain demanded lateral force within each axle friction circle', () => {
    const def = getVehicleDefinition('northstar-rs');
    const straight = createVehicleState(def); straight.speedMps = 30; straight.gear = 3;
    straight.assists.automaticGearbox = false; straight.turboSpool = 1;
    const sliding = structuredClone(straight); sliding.lateralSpeedMps = 2;
    const input = { throttle: 1, brake: 0, steer: 0, performanceMode: true };
    const straightResult = stepVehicle(straight, input, { integrateMotion: false });
    const slidingResult = stepVehicle(sliding, input, { integrateMotion: false });
    expect(slidingResult.driveForceN).toBeLessThan(straightResult.driveForceN);
    expect(slidingResult.driveForceN).toBeGreaterThan(0); expect(slidingResult.lateralForceN).toBeLessThan(-1000);
    for (const axle of ['front', 'rear']) {
      const wheels = slidingResult.wheelForces.filter(w => w.id.startsWith(axle));
      const load = wheels.reduce((sum, w) => sum + w.forceLocalN.y, 0);
      const lateral = wheels.reduce((sum, w) => sum + w.forceLocalN.x, 0);
      const longitudinal = wheels.reduce((sum, w) => sum + w.forceLocalN.z, 0);
      expect(Math.hypot(lateral, longitudinal)).toBeLessThanOrEqual(slidingResult.tyreGrip * load + 1e-6);
    }
    expect(sliding.speedMps).toBe(30); expect(sliding.lateralSpeedMps).toBe(2); expect(sliding.position).toEqual(straight.position);
  });
});

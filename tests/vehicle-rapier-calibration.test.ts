import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { calibrateVehicle, createVehicleState, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';
import { ONE_FOOT_METRES } from '../src/vehicles/calibration';

const flat = {
  positions: new Float32Array([-50, 0, -50, 50, 0, -50, -50, 0, 4000, 50, 0, 4000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const fullPower = { throttle: 1, brake: 0, steer: 0, performanceMode: true };
interface Measurement {
  vehicleId: string;
  standing100S: number | null; standing200S: number | null; standing300S: number | null;
  oneFootTimeS: number | null;
  rollout100S: number | null; rollout200S: number | null; rollout300S: number | null;
  pureStanding100S: number; pureStanding200S: number; pureStanding300S: number;
  physicalVersusPure100Percent: number | null; physicalVersusPure200Percent: number | null; physicalVersusPure300Percent: number | null;
  referenceTiming: string; reference100S: number | null; reference200S: number | null; reference300S: number | null;
  referenceRollout100ErrorPercent: number | null; referenceRollout200ErrorPercent: number | null; referenceRollout300ErrorPercent: number | null;
  maxLateralDisplacementM: number; minimumGroundedWheels: number; firstContactLoss: unknown;
  impactCount: number; destroyed: boolean; distanceM: number; finalSpeedMps: number; elapsedS: number; fuelUsedL: number; energyUsedKwh: number;
}

describe('actual production Rapier drivetrain calibration on a synthetic level surface', () => {
  const measurements: Measurement[] = [];
  beforeAll(async () => {
    for (const def of VEHICLES) {
      const state = createVehicleState(def, { x: 0, y: def.cogHeightM, z: 0 });
      const world = await PhysicsWorld.create(flat, null, state);
      try {
        for (let tick = 0; tick < 240; tick++) world.step({ throttle: 0, brake: 1, steer: 0 });
        expect(Math.abs(world.state.speedMps), def.id + ' settled launch').toBeLessThan(0.01);
        const start = { ...world.state.position };
        const startFuel = world.state.fuelUsedL, startEnergy = world.state.energyUsedKwh;
        const times: (number | null)[] = [null, null, null];
        let oneFootTime: number | null = null;
        let minimumGroundedWheels = 4, maxLateral = 0, ticks = 0;
        let firstContactLoss: unknown = null;
        for (; ticks < 30 / VEHICLE_FIXED_DT; ticks++) {
          const oldSpeed = world.body.linvel().z, oldDistance = world.state.position.z - start.z;
          world.step(fullPower);
          const speed = world.body.linvel().z, distance = world.state.position.z - start.z;
          for (let i = 0; i < 3; i++) {
            const threshold = (i + 1) * 100 / 3.6;
            if (times[i] === null && speed >= threshold) times[i] = ticks * VEHICLE_FIXED_DT + VEHICLE_FIXED_DT * (threshold - oldSpeed) / (speed - oldSpeed);
          }
          if (oneFootTime === null && distance >= ONE_FOOT_METRES) oneFootTime = ticks * VEHICLE_FIXED_DT + VEHICLE_FIXED_DT * (ONE_FOOT_METRES - oldDistance) / (distance - oldDistance);
          minimumGroundedWheels = Math.min(minimumGroundedWheels, Object.values(world.state.wheels).filter(w => w.grounded).length);
          if (firstContactLoss === null && minimumGroundedWheels < 4) firstContactLoss = { timeS: (ticks + 1) * VEHICLE_FIXED_DT, speedMps: speed, position: { ...world.state.position }, rotation: { ...world.body.rotation() }, velocity: { ...world.body.linvel() }, angularVelocity: { ...world.body.angvel() }, wheels: structuredClone(world.state.wheels) };
          maxLateral = Math.max(maxLateral, Math.abs(world.state.position.x - start.x));
          if (times[2] !== null) { ticks++; break; }
        }
        const pure = calibrateVehicle(def, 30);
        const error = (value: number | null, target: number | null) => value === null || target === null ? null : (value - target) / target * 100;
        const rollout = times.map(time => time === null || oneFootTime === null ? null : time - oneFootTime);
        const isRollout = def.reference.accelerationProtocol?.timing === 'one-foot-rollout';
        measurements.push({
          vehicleId: def.id, standing100S: times[0]!, standing200S: times[1]!, standing300S: times[2]!, oneFootTimeS: oneFootTime,
          rollout100S: rollout[0]!, rollout200S: rollout[1]!, rollout300S: rollout[2]!,
          pureStanding100S: pure.acceleration100S!, pureStanding200S: pure.acceleration200S!, pureStanding300S: pure.acceleration300S!,
          physicalVersusPure100Percent: error(times[0]!, pure.acceleration100S), physicalVersusPure200Percent: error(times[1]!, pure.acceleration200S), physicalVersusPure300Percent: error(times[2]!, pure.acceleration300S),
          referenceTiming: def.reference.accelerationProtocol?.timing ?? 'undisclosed', reference100S: pure.reference100S, reference200S: pure.reference200S, reference300S: pure.reference300S,
          referenceRollout100ErrorPercent: isRollout ? error(rollout[0]!, pure.reference100S) : null,
          referenceRollout200ErrorPercent: isRollout ? error(rollout[1]!, pure.reference200S) : null,
          referenceRollout300ErrorPercent: isRollout ? error(rollout[2]!, pure.reference300S) : null,
          maxLateralDisplacementM: maxLateral, minimumGroundedWheels, firstContactLoss, impactCount: world.impactCount, destroyed: world.state.destroyed,
          distanceM: world.state.position.z - start.z, finalSpeedMps: world.body.linvel().z, elapsedS: ticks * VEHICLE_FIXED_DT,
          fuelUsedL: world.state.fuelUsedL - startFuel, energyUsedKwh: world.state.energyUsedKwh - startEnergy,
        });
      } finally { world.dispose(); }
    }
    if (process.env.TCR_WRITE_RAPIER_CALIBRATION === '1') {
      const sourceHash = createHash('sha256');
      for (const file of [...readdirSync('src/vehicles').map(name => 'src/vehicles/' + name), 'src/app/physics-world.ts', 'tests/vehicle-rapier-calibration.test.ts'].sort()) sourceHash.update(file).update(readFileSync(file));
      writeFileSync('assets/vehicle-reference-data/rapier-calibration.json', JSON.stringify({
        schemaVersion: 1, createdAt: new Date().toISOString(), baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sourceSha256: sourceHash.digest('hex'),
        environment: { node: process.version, platform: process.platform, arch: process.arch },
        verdict: 'DEVELOPMENT MEASUREMENTS — G05/G06 NOT ACCEPTED',
        recovery: 'Harness reconstructed from retained source after workspace loss; all numbers below are freshly executed.',
        fixture: { backend: 'production PhysicsWorld and pinned Rapier 0.21.0 WASM', type: 'synthetic planar 100 × 4050 m triangle surface', settleS: 2, fixedDtS: VEHICLE_FIXED_DT, speedMeasurement: 'actual rigid-body forward world velocity on a straight level surface', rolloutMeasurement: 'actual body displacement through 0.3048 m, linearly interpolated between ticks', input: 'full throttle, performance mode, no nitro', tuning: 'stock sport tyre; default assists; full initial resources before settling', driverMassAddedKg: 0 },
        limitations: ['No Canadian road or browser/GPU is involved in this controlled comparison.', 'Unknown manufacturer timing conventions remain unresolved; only the disclosed Nevera rollout is compared.', 'Reference tyres, driver mass, atmospheric conditions and factory software are not fully reproduced.', 'No complete handling calibration, visual inspection or release gate is established.'],
        measurements,
      }, null, 2) + '\n');
    }
  }, 60_000);
  it('measures each original car through the actual dynamic chassis without collision, contact loss or lateral departure', () => {
    expect(measurements).toHaveLength(10);
    for (const result of measurements) {
      expect(result.standing100S, result.vehicleId).not.toBeNull(); expect(result.standing200S, result.vehicleId).not.toBeNull(); expect(result.standing300S, result.vehicleId).not.toBeNull();
      expect(result.minimumGroundedWheels, result.vehicleId).toBe(4);
      expect(result.maxLateralDisplacementM, result.vehicleId).toBeLessThan(0.01);
      expect(result.impactCount, result.vehicleId).toBe(0); expect(result.destroyed, result.vehicleId).toBe(false);
      expect(result.distanceM, result.vehicleId).toBeGreaterThan(200); expect(result.finalSpeedMps, result.vehicleId).toBeGreaterThanOrEqual(300 / 3.6);
    }
  });
  it('retains the unchanged ten-percent disclosed-rollout tolerance with real suspension and contact forces', () => {
    const result = measurements.find(m => m.vehicleId === 'aurora-e')!;
    expect(result.referenceTiming).toBe('one-foot-rollout');
    for (const error of [result.referenceRollout100ErrorPercent, result.referenceRollout200ErrorPercent, result.referenceRollout300ErrorPercent]) {
      expect(error).not.toBeNull(); expect(Math.abs(error!)).toBeLessThanOrEqual(10);
    }
  });
});

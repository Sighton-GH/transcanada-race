import { afterAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, NPC_VEHICLES, stepVehicle, VEHICLES, WHEEL_IDS } from '../src/vehicles';
import type { Vec3, WheelContact, WheelId } from '../src/vehicles';
import { suspensionCompressionVelocity } from '../src/vehicles/suspension';

// Reconstructed after transient-workspace loss. This file defines executable
// checks; it is not evidence that this recovered source has passed a new run.
const plus = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const times = (a: Vec3, n: number): Vec3 => ({ x: a.x * n, y: a.y * n, z: a.z * n });
const minus = (a: Vec3, b: Vec3): Vec3 => plus(a, times(b, -1));
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const unit = (v: Vec3): Vec3 => times(v, 1 / norm(v));
function rotated(vector: Vec3, angularVelocity: Vec3, time: number): Vec3 {
  const speed = norm(angularVelocity);
  if (speed === 0) return { ...vector };
  const axis = times(angularVelocity, 1 / speed), angle = speed * time;
  return plus(plus(times(vector, Math.cos(angle)), times(cross(axis, vector), Math.sin(angle))), times(axis, dot(axis, vector) * (1 - Math.cos(angle))));
}
const flat = (y = 0) => ({
  positions: new Float32Array([-50, y, -50, 50, y, -50, 50, y, 50, -50, y, 50]),
  indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
});
const observations: Record<string, unknown[]> = { derivative: [], movingPlatform: [], contactPlane: [], gripCircle: [] };
afterAll(() => {
  if (process.env.TCR_WRITE_VEHICLE_INDEPENDENT !== '1') return;
  const paths = [
    'src/app/physics-world.ts', 'src/vehicles/dynamics.ts', 'src/vehicles/powertrain.ts',
    'src/vehicles/suspension.ts', 'src/vehicles/definitions.ts', 'tests/vehicle-independent-audit.test.ts',
  ];
  writeFileSync('evidence/vehicle-independent-recovered-measurements.json', JSON.stringify({
    schemaVersion: 1, generatedAt: new Date().toISOString(),
    repositoryHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).trim(),
    recoveryRun: true,
    scope: 'New execution of reconstructed independent cases. Source digests identify the working tree; no lost evidence hashes or release gate PASS are claimed.',
    sourceSha256: Object.fromEntries(paths.map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')])),
    observations,
  }, null, 2) + '\n');
});

describe('independent suspension and drivetrain boundary audit', () => {
  it('matches an independent moving and rotating three-dimensional ray-plane intersection derivative', () => {
    for (const tilt of [0.02, 0.4, 1.2]) for (const sense of [-1, 1]) {
      const up = unit({ x: 0.1, y: 1, z: -0.13 });
      const normal = unit({ x: Math.sin(tilt), y: Math.cos(tilt), z: 0.08 });
      expect(dot(up, normal)).toBeGreaterThan(0.2);
      const center = { x: 7, y: 2, z: -4 }, offset = { x: 0.7, y: -0.2, z: 1.4 };
      const mount = plus(center, offset), rayLength = 0.43;
      const point = minus(mount, times(up, rayLength));
      const groundPivot = plus(point, times(unit(cross(normal, { x: 0, y: 0, z: 1 })), 2.3));
      const chassisOmega = { x: 0.7 * sense, y: -0.3, z: 0.4 };
      const groundOmega = { x: -0.6, y: 0.4 * sense, z: 0.2 };
      const chassisVelocity = { x: 32, y: 0.4, z: 48 }, groundVelocity = { x: 6, y: -0.2, z: 3 };
      const rayLengthAt = (time: number) => {
        const movedMount = plus(plus(center, times(chassisVelocity, time)), rotated(offset, chassisOmega, time));
        const movedUp = rotated(up, chassisOmega, time);
        const movedNormal = rotated(normal, groundOmega, time);
        const movedPivot = plus(groundPivot, times(groundVelocity, time));
        return dot(movedNormal, minus(movedMount, movedPivot)) / dot(movedNormal, movedUp);
      };
      const epsilon = 1e-6;
      const oracle = -(rayLengthAt(epsilon) - rayLengthAt(-epsilon)) / (2 * epsilon);
      const mountVelocity = plus(chassisVelocity, cross(chassisOmega, offset));
      const groundAtPoint = plus(groundVelocity, cross(groundOmega, minus(point, groundPivot)));
      const actual = suspensionCompressionVelocity(up, normal, rayLength, mountVelocity, groundAtPoint, chassisOmega);
      observations.derivative!.push({ tilt, sense, actual, oracle, absoluteErrorMps: Math.abs(actual - oracle) });
      expect(actual).toBeCloseTo(oracle, 5);
      const commonVelocity = { x: -81, y: 7, z: 19 };
      expect(suspensionCompressionVelocity(up, normal, rayLength, plus(mountVelocity, commonVelocity), plus(groundAtPoint, commonVelocity), chassisOmega)).toBeCloseTo(actual, 10);
    }
  });

  it('removes common vertical platform motion from actual Rapier suspension damping', async () => {
    const def = getVehicleDefinition('aurora-e'), state = createVehicleState(def);
    state.position = { x: 0, y: def.cogHeightM, z: 0 };
    const physics = await PhysicsWorld.create(flat(-50), null, state);
    try {
      const platform = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(0, -0.2, 0).setLinvel(0, 3, 0));
      physics.world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.2, 20).setFriction(0), platform);
      physics.step({ throttle: 0, brake: 0, steer: 0 }); // Publish the external platform to the broad phase.
      physics.body.setLinvel({ x: 0, y: 3, z: 0 }, true); // Fixture initial condition only.
      const result = physics.step({ throttle: 0, brake: 0, steer: 0 });
      expect(result.wheelForces.every(wheel => wheel.grounded)).toBe(true);
      for (const wheel of result.wheelForces) {
        const springForce = state.wheels[wheel.id].compressionM * def.springRateNPerM;
        observations.movingPlatform!.push({ wheel: wheel.id, forceN: wheel.forceLocalN.y, springForceN: springForce });
        expect(wheel.forceLocalN.y).toBeCloseTo(springForce, 4);
      }
    } finally { physics.dispose(); }
  });

  it('preserves the declared tyre-force norm when applying it to a compound-tilted chassis contact plane', async () => {
    const def = getVehicleDefinition('aurora-e');
    const samples: { actualNorm: number; localNorm: number; rightProjection: number; forwardProjection: number; localX: number; localZ: number }[] = [];
    const violations: Record<string, unknown>[] = [];
    for (const angle of [0.2, 0.4, 0.6]) for (const lateralVelocity of [-0.5, -2, -4]) {
      const axis = unit({ x: 1, y: 0, z: 1 }), state = createVehicleState(def);
      state.position = { x: 0, y: def.cogHeightM, z: 0 };
      state.rotation = { ...times(axis, Math.sin(angle / 2)), w: Math.cos(angle / 2) };
      const forward = rotated({ x: 0, y: 0, z: 1 }, axis, angle);
      const planeForward = unit({ x: forward.x, y: 0, z: forward.z });
      const planeRight = { x: planeForward.z, y: 0, z: -planeForward.x };
      const physics = await PhysicsWorld.create(flat(), null, state);
      const forceSpy = vi.spyOn(physics.body, 'addForceAtPoint');
      try {
        physics.body.setLinvel({ x: lateralVelocity, y: 0, z: 20 }, true);
        const result = physics.step({ throttle: 1, brake: 0, steer: 0, performanceMode: true });
        const contacted = result.wheelForces.filter(wheel => wheel.grounded);
        expect(forceSpy.mock.calls).toHaveLength(contacted.length);
        contacted.forEach((wheel, index) => {
          const applied = forceSpy.mock.calls[index]![0];
          const tyreWorld = minus(applied, { x: 0, y: wheel.forceLocalN.y, z: 0 });
          const actualNorm = norm(tyreWorld), localNorm = Math.hypot(wheel.forceLocalN.x, wheel.forceLocalN.z);
          const limit = result.tyreGrip * wheel.forceLocalN.y;
          const sample = { actualNorm, localNorm, rightProjection: dot(tyreWorld, planeRight), forwardProjection: dot(tyreWorld, planeForward), localX: wheel.forceLocalN.x, localZ: wheel.forceLocalN.z };
          samples.push(sample);
          observations.contactPlane!.push({ angle, lateralVelocity, wheel: wheel.id, applied, tyreWorld, limit, ...sample });
          if (actualNorm > limit + 0.001) violations.push({ angle, lateralVelocity, wheel: wheel.id, actual: actualNorm, limit });
        });
      } finally { forceSpy.mockRestore(); physics.dispose(); }
    }
    expect(violations, JSON.stringify(violations.slice(0, 4))).toEqual([]);
    expect(samples.length).toBeGreaterThan(0);
    for (const sample of samples) {
      expect(sample.actualNorm).toBeCloseTo(sample.localNorm, 2);
      expect(sample.rightProjection).toBeCloseTo(sample.localX, 2);
      expect(sample.forwardProjection).toBeCloseTo(sample.localZ, 2);
    }
  });

  it('rejects unsupported near-normal-forward contacts and preserves handedness at the supported boundary', async () => {
    const def = getVehicleDefinition('aurora-e'), frontZ = def.wheelbaseM * (1 - def.frontWeightFraction);
    for (const alignment of [0.19, 0.2001, 0.25]) {
      const slope = Math.sqrt(1 - alignment ** 2) / alignment;
      const height = (z: number) => slope * (z - frontZ);
      const surface = {
        positions: new Float32Array([-50, height(-50), -50, 50, height(-50), -50, 50, height(50), 50, -50, height(50), 50]),
        indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
      };
      const state = createVehicleState(def);
      state.position = { x: 0, y: def.cogHeightM, z: 0 };
      const physics = await PhysicsWorld.create(surface, null, state);
      const forceSpy = vi.spyOn(physics.body, 'addForceAtPoint');
      try {
        physics.body.setLinvel({ x: -1, y: 0, z: 20 }, true);
        const result = physics.step({ throttle: 1, brake: 0, steer: 0, performanceMode: true });
        const contacted = result.wheelForces.filter(wheel => wheel.grounded);
        expect(forceSpy.mock.calls).toHaveLength(contacted.length);
        if (alignment < 0.2) { expect(contacted).toHaveLength(0); continue; }
        expect(contacted.length).toBeGreaterThan(0);
        const planeForward = { x: 0, y: Math.sqrt(1 - alignment ** 2), z: alignment };
        const planeNormal = { x: 0, y: alignment, z: -Math.sqrt(1 - alignment ** 2) };
        contacted.forEach((wheel, index) => {
          const tyreWorld = minus(forceSpy.mock.calls[index]![0], times(planeNormal, wheel.forceLocalN.y));
          expect(Object.values(tyreWorld).every(Number.isFinite)).toBe(true);
          expect(tyreWorld.x).toBeCloseTo(wheel.forceLocalN.x, 2);
          expect(dot(tyreWorld, planeForward)).toBeCloseTo(wheel.forceLocalN.z, 2);
          expect(norm(tyreWorld)).toBeLessThanOrEqual(result.tyreGrip * wheel.forceLocalN.y + 0.01);
        });
      } finally { forceSpy.mockRestore(); physics.dispose(); }
    }
  });

  it('does not grant extra tyre force beyond a loaded axle circle during hard braking or backward motion', () => {
    const violations: Record<string, unknown>[] = [];
    for (const id of ['aurora-e', 'northstar-rs']) for (const speed of [-30, 30]) for (const brake of [0, 1]) {
      const state = createVehicleState(id);
      state.speedMps = speed; state.lateralSpeedMps = 2; state.gear = 2;
      state.assists.automaticGearbox = false; state.turboSpool = 1;
      const result = stepVehicle(state, { throttle: brake ? 0 : 1, brake, steer: 0, performanceMode: true }, { integrateMotion: false, grip: 0.2 });
      for (const axle of ['front', 'rear']) {
        const sum = result.wheelForces.filter(wheel => wheel.id.startsWith(axle)).reduce((total, wheel) => plus(total, wheel.forceLocalN), { x: 0, y: 0, z: 0 });
        const actual = Math.hypot(sum.x, sum.z), limit = result.tyreGrip * sum.y;
        const sample = { id, speed, brake, axle, actual, limit, excessPercent: (actual / limit - 1) * 100 };
        observations.gripCircle!.push(sample);
        if (actual > limit + 1e-6) violations.push(sample);
      }
    }
    expect(violations, JSON.stringify(violations.slice().sort((a, b) => Number(b.excessPercent) - Number(a.excessPercent)).slice(0, 4))).toEqual([]);
  });

  it('keeps load-aware traction finite and gives unsupported axles no propulsion or tyre forces', () => {
    for (const def of VEHICLES) for (const frontFraction of [0, 0.001, 0.5, 0.999, 1]) {
      const state = createVehicleState(def);
      state.speedMps = 20; state.lateralSpeedMps = 0.5; state.turboSpool = 1;
      state.assists.automaticGearbox = false; state.gear = Math.min(3, def.gearRatios.length);
      const contacts = Object.fromEntries(WHEEL_IDS.map(id => {
        const load = def.massKg * 9.80665 * 0.4 * (id.startsWith('front') ? frontFraction : 1 - frontFraction) / 2;
        return [id, { grounded: load > 0, compressionM: load / def.springRateNPerM, compressionVelocityMps: 0 }];
      })) as Record<WheelId, WheelContact>;
      const result = stepVehicle(state, { throttle: 1, brake: 0, steer: 0, performanceMode: true }, { integrateMotion: false, wheelContacts: contacts });
      expect(Number.isFinite(result.driveForceN)).toBe(true);
      expect(result.driveForceN).toBeGreaterThanOrEqual(0);
      for (const wheel of result.wheelForces) {
        expect(Object.values(wheel.forceLocalN).every(Number.isFinite)).toBe(true);
        if (!contacts[wheel.id].grounded) expect(norm(wheel.forceLocalN)).toBe(0);
      }
      if (def.drivetrain === 'rwd' && frontFraction === 1) expect(result.driveForceN).toBe(0);
    }
  });

  it('conserves the sum of tyre forces even for sub-newton contacts and accounts only for delivered braking work', () => {
    const def = getVehicleDefinition('aurora-e');
    for (const totalLoad of [0.0001, 0.2, 100, 10000]) for (const frontFraction of [0, 0.001, 0.5, 0.999, 1]) for (const speed of [-30, 30]) {
      const state = createVehicleState(def);
      state.speedMps = speed; state.batteryKwh = def.batteryCapacityKwh / 2; state.brakeTemperatureC = 18;
      const contacts = Object.fromEntries(WHEEL_IDS.map(id => {
        const load = totalLoad * (id.startsWith('front') ? frontFraction : 1 - frontFraction) / 2;
        return [id, { grounded: load > 0, compressionM: load / def.springRateNPerM, compressionVelocityMps: 0 }];
      })) as Record<WheelId, WheelContact>;
      const result = stepVehicle(state, { throttle: 0, brake: 1, steer: 0 }, { integrateMotion: false, wheelContacts: contacts, grip: 0.2 });
      const sum = result.wheelForces.reduce((value, wheel) => value + wheel.forceLocalN.z, 0);
      expect(sum - result.dragForceN).toBeCloseTo(result.longitudinalForceN, 9);
      expect(Math.abs(sum)).toBeCloseTo(result.brakeForceN + Math.abs(result.rollingForceN), 9);
      const brakingWorkW = result.brakeForceN * Math.abs(speed);
      expect(result.regenPowerW).toBeCloseTo(brakingWorkW * 0.58, 8);
      expect(state.energyRegeneratedKwh * 3600000 * 120).toBeCloseTo(result.regenPowerW, 8);
      expect(state.brakeTemperatureC).toBeCloseTo(18 + (brakingWorkW - result.regenPowerW) * 0.85 / 40000 / 120, 10);
    }
  });

  it('cuts positive drive torque above redline in either travel direction without editing measured motion', () => {
    for (const def of [...VEHICLES, ...NPC_VEHICLES]) for (const sense of [-1, 1]) {
      const state = createVehicleState(def);
      state.assists.automaticGearbox = false; state.gear = 1; state.turboSpool = 1;
      state.speedMps = sense * (def.redlineRpm + 350) * Math.PI / 30 * def.wheelRadiusM / (def.gearRatios[0]! * def.finalDrive);
      const speed = state.speedMps, position = { ...state.position };
      const result = stepVehicle(state, { throttle: 1, brake: 0, steer: 0, performanceMode: true, nitro: true }, { integrateMotion: false });
      expect(result.driveForceN).toBe(0);
      expect(result.longitudinalForceN * speed).toBeLessThan(0);
      expect(state.speedMps).toBe(speed); expect(state.position).toEqual(position);
      expect(state.engineRpm).toBeCloseTo(def.redlineRpm + 350, 7);
    }
  });
});

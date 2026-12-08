import { afterAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, stepVehicle, WHEEL_IDS } from '../src/vehicles';
import type { Vec3, WheelContact, WheelId } from '../src/vehicles';

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale = (a: Vec3, x: number): Vec3 => ({ x: a.x * x, y: a.y * x, z: a.z * x });
const subtract = (a: Vec3, b: Vec3) => add(a, scale(b, -1));
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec3) => scale(a, 1 / norm(a));
function rotate(v: Vec3, omega: Vec3, time: number): Vec3 {
  const speed = norm(omega); if (speed === 0) return { ...v };
  const axis = scale(omega, 1 / speed), angle = speed * time;
  return add(add(scale(v, Math.cos(angle)), scale(cross(axis, v), Math.sin(angle))), scale(axis, dot(axis, v) * (1 - Math.cos(angle))));
}
const flat = (y = 0) => ({ positions: new Float32Array([-50, y, -50, 50, y, -50, 50, y, 50, -50, y, 50]), indices: new Uint32Array([0, 2, 1, 0, 3, 2]) });
const observations: Record<string, unknown[]> = { totalContact: [], boundary: [], work: [], antiRoll: [] };
afterAll(() => {
  if (process.env.TCR_WRITE_CONTACT_REACTION !== '1') return;
  const paths = ['src/vehicles/dynamics.ts', 'src/app/physics-world.ts', 'src/vehicles/types.ts', 'src/vehicles/suspension.ts', 'src/vehicles/definitions.ts', 'tests/vehicle-contact-reaction.test.ts'];
  writeFileSync('evidence/vehicle-total-reaction-measurements.json', JSON.stringify({
    schemaVersion: 1, generatedAt: new Date().toISOString(), baseHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    scope: 'Fresh controlled actual Rapier wheel-force and suspension virtual-work checks. No complete vehicle, road, visual or release acceptance.',
    sourceSha256: Object.fromEntries(paths.map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')])), observations,
  }, null, 2) + '\n');
});

describe('complete wheel contact reaction and suspension work', () => {
  it('bounds the complete applied wheel force by its actual surface-normal reaction under compound tilt', async () => {
    const definition = getVehicleDefinition('aurora-e'), failures: unknown[] = [];
    for (const angle of [0.2, 0.4, 0.6]) for (const lateralVelocity of [-0.5, -2, -4]) {
      const axis = unit({ x: 1, y: 0, z: 1 }), state = createVehicleState(definition);
      state.position = { x: 0, y: definition.cogHeightM, z: 0 };
      state.rotation = { ...scale(axis, Math.sin(angle / 2)), w: Math.cos(angle / 2) };
      const physics = await PhysicsWorld.create(flat(), null, state), forceSpy = vi.spyOn(physics.body, 'addForceAtPoint');
      try {
        physics.body.setLinvel({ x: lateralVelocity, y: 0, z: 20 }, true);
        const telemetry = physics.step({ throttle: 1, brake: 0, steer: 0, performanceMode: true });
        const contacts = telemetry.wheelForces.filter(wheel => wheel.grounded);
        expect(forceSpy.mock.calls).toHaveLength(contacts.length);
        contacts.forEach((wheel, index) => {
          const actual = forceSpy.mock.calls[index]![0], normal = actual.y;
          const tangent = Math.hypot(actual.x, actual.z), limit = telemetry.tyreGrip * normal;
          const result = { angle, lateralVelocity, wheel: wheel.id, actual, normalN: normal, tangentN: tangent, limitN: limit, ratio: tangent / limit, reportedNormalN: wheel.forceLocalN.y };
          observations.totalContact!.push(result);
          if (normal < 0 || tangent > limit + 0.001 || Math.abs(normal - wheel.forceLocalN.y) > 0.001) failures.push(result);
        });
      } finally { forceSpy.mockRestore(); physics.dispose(); }
    }
    expect(failures, JSON.stringify(failures.slice(0, 3))).toEqual([]);
  });

  it('uses the same complete-contact bound at the support cutoff and refuses a near-tangent unsupported ray', async () => {
    const definition = getVehicleDefinition('aurora-e'), frontZ = definition.wheelbaseM * (1 - definition.frontWeightFraction);
    for (const alignment of [0.19, 0.2001, 0.25]) {
      const sine = Math.sqrt(1 - alignment ** 2), slope = sine / alignment;
      const height = (z: number) => slope * (z - frontZ), normal = { x: 0, y: alignment, z: -sine };
      const surface = { positions: new Float32Array([-50, height(-50), -50, 50, height(-50), -50, 50, height(50), 50, -50, height(50), 50]), indices: new Uint32Array([0, 2, 1, 0, 3, 2]) };
      const state = createVehicleState(definition); state.position = { x: 0, y: definition.cogHeightM, z: 0 };
      const physics = await PhysicsWorld.create(surface, null, state), forceSpy = vi.spyOn(physics.body, 'addForceAtPoint');
      try {
        physics.body.setLinvel({ x: -1, y: 0, z: 20 }, true);
        const telemetry = physics.step({ throttle: 1, brake: 0, steer: 0, performanceMode: true });
        const contacts = telemetry.wheelForces.filter(wheel => wheel.grounded);
        expect(forceSpy.mock.calls).toHaveLength(contacts.length);
        if (alignment < 0.2) { expect(contacts).toHaveLength(0); continue; }
        expect(contacts.length).toBeGreaterThan(0);
        contacts.forEach((wheel, index) => {
          const actual = forceSpy.mock.calls[index]![0], normalN = dot(actual, normal), tangentN = norm(subtract(actual, scale(normal, normalN)));
          observations.boundary!.push({ alignment, wheel: wheel.id, actual, normalN, tangentN, limitN: telemetry.tyreGrip * normalN, reportedNormalN: wheel.forceLocalN.y });
          expect(Object.values(actual).every(Number.isFinite)).toBe(true);
          expect(normalN).toBeGreaterThan(0);
          expect(normalN).toBeCloseTo(wheel.forceLocalN.y, 2);
          expect(tangentN).toBeLessThanOrEqual(telemetry.tyreGrip * normalN + 0.01);
        });
      } finally { forceSpy.mockRestore(); physics.dispose(); }
    }
  });

  it.each([0.2, 0.4, 0.6].flatMap(angle => [0, 3].map(platformSpeed => ({ angle, platformSpeed }))))('preserves suspension virtual work at pitch $angle with platform speed $platformSpeed m/s', async ({ angle, platformSpeed }) => {
    const definition = getVehicleDefinition('aurora-e'), state = createVehicleState(definition);
    const pitchAxis = { x: 1, y: 0, z: 0 }, up = rotate({ x: 0, y: 1, z: 0 }, pitchAxis, angle);
    const q = { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) };
    state.position = { x: 0, y: 2, z: 0 }; state.rotation = q;
    const physics = await PhysicsWorld.create(flat(-50), null, state);
    const platform = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(0, -0.2, 0).setLinvel(0, platformSpeed, 0));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.2, 20).setFriction(0), platform);
    physics.step({ throttle: 0, brake: 0, steer: 0 }); // Publish the externally created platform.
    const groundY = platform.translation().y + 0.2, groundVelocity = platform.linvel();
    const reach = definition.wheelRadiusM + definition.suspensionTravelM, compression = 0.12;
    const mountFor = (id: WheelId): Vec3 => {
      const front = id.startsWith('front'), staticLoad = definition.massKg * 9.80665 * (front ? definition.frontWeightFraction : 1 - definition.frontWeightFraction) / 2;
      return { x: (id.endsWith('Left') ? -1 : 1) * definition.trackM / 2,
        y: definition.wheelRadiusM - definition.cogHeightM + definition.suspensionTravelM - staticLoad / definition.springRateNPerM,
        z: definition.wheelbaseM * (front ? 1 - definition.frontWeightFraction : -definition.frontWeightFraction) };
    };
    const frontOffset = rotate(mountFor('frontLeft'), pitchAxis, angle);
    // Direct body writes establish this controlled fixture; normal game driving does not do this.
    physics.body.setRotation(q, true);
    physics.body.setTranslation({ x: 0, y: groundY + (reach - compression) * up.y - frontOffset.y, z: 0 }, true);
    physics.body.setLinvel({ x: 0.2, y: platformSpeed - 0.25, z: 1 }, true);
    physics.body.setAngvel({ x: 0.1, y: 0, z: 0.15 }, true);
    const center = { ...physics.body.translation() }, velocity = { ...physics.body.linvel() }, omega = { ...physics.body.angvel() };
    const forceSpy = vi.spyOn(physics.body, 'addForceAtPoint');
    try {
      const telemetry = physics.step({ throttle: 0, brake: 0, steer: 0 });
      const contacts = telemetry.wheelForces.filter(wheel => wheel.grounded);
      expect(contacts.map(wheel => wheel.id)).toEqual(['frontLeft', 'frontRight']);
      expect(state.wheels.frontLeft.compressionM).toBeCloseTo(state.wheels.frontRight.compressionM, 9); // No anti-roll difference in this fixture.
      contacts.forEach((wheel, index) => {
        const offset = rotate(mountFor(wheel.id), pitchAxis, angle);
        const lengthAt = (time: number) => {
          const mount = add(add(center, scale(velocity, time)), rotate(offset, omega, time));
          const direction = rotate(up, omega, time);
          return (mount.y - groundY - groundVelocity.y * time) / direction.y;
        };
        const epsilon = 1e-6, compressionRate = -(lengthAt(epsilon) - lengthAt(-epsilon)) / (2 * epsilon);
        const axialForce = definition.springRateNPerM * state.wheels[wheel.id].compressionM + definition.dampingNsPerM * compressionRate;
        expect(axialForce).toBeGreaterThan(0); expect(axialForce).toBeLessThan(definition.massKg * 9.80665 * Math.cos(angle) * 1.5);
        const [actual, point] = forceSpy.mock.calls[index]!;
        const relativeAtHit = subtract(add(velocity, cross(omega, subtract(point, center))), groundVelocity);
        const actualPowerW = actual.y * relativeAtHit.y, expectedPowerW = -axialForce * compressionRate;
        const normalForceAxialProjectionN = actual.y * up.y;
        const result = { angle, platformSpeed, wheel: wheel.id, compressionRate, axialForceN: axialForce, normalForceN: actual.y, normalForceAxialProjectionN, actualPowerW, expectedPowerW,
          forceErrorN: Math.abs(normalForceAxialProjectionN - axialForce), workErrorW: Math.abs(actualPowerW - expectedPowerW) };
        observations.work!.push(result);
        expect(result.forceErrorN).toBeLessThan(0.02);
        expect(result.workErrorW).toBeLessThan(0.02);
      });
    } finally { forceSpy.mockRestore(); physics.dispose(); }
  });

  it('transfers anti-roll force in axial units before projecting each contact into its own normal', () => {
    const definition = getVehicleDefinition('aurora-e'), state = createVehicleState(definition);
    const compression = [0.04, 0.07, 0.06, 0.08], alignment = [0.3, 0.9, 0.65, 0.85];
    const contacts = Object.fromEntries(WHEEL_IDS.map((id, index) => [id, { grounded: true, compressionM: compression[index]!, compressionVelocityMps: 0, suspensionNormalDot: alignment[index]! }])) as Record<WheelId, WheelContact>;
    const telemetry = stepVehicle(state, { throttle: 0, brake: 0, steer: 0 }, { integrateMotion: false, wheelContacts: contacts });
    const energy = (c: number[]) => 0.5 * definition.springRateNPerM * (c.reduce((total, value) => total + value ** 2, 0) + 0.22 * ((c[0]! - c[1]!) ** 2 + (c[2]! - c[3]!) ** 2));
    telemetry.wheelForces.forEach((wheel, index) => {
      const epsilon = 1e-6, above = [...compression], below = [...compression]; above[index]! += epsilon; below[index]! -= epsilon;
      const gradientN = (energy(above) - energy(below)) / (2 * epsilon), axialProjectionN = wheel.forceLocalN.y * alignment[index]!;
      observations.antiRoll!.push({ wheel: wheel.id, gradientN, normalN: wheel.forceLocalN.y, axialProjectionN, alignment: alignment[index] });
      expect(axialProjectionN).toBeCloseTo(gradientN, 5);
    });
  });

  it('refuses nonfinite, nonpositive and unsupported explicit contact alignments', () => {
    for (const alignment of [NaN, Infinity, -1, 0, 0.2]) {
      const state = createVehicleState('aurora-e');
      const contacts = Object.fromEntries(WHEEL_IDS.map(id => [id, { grounded: true, compressionM: 0.1, compressionVelocityMps: 0, suspensionNormalDot: alignment }])) as Record<WheelId, WheelContact>;
      const result = stepVehicle(state, { throttle: 1, brake: 0, steer: 0 }, { integrateMotion: false, wheelContacts: contacts });
      expect(result.wheelForces.every(wheel => !wheel.grounded && norm(wheel.forceLocalN) === 0)).toBe(true);
      expect(result.driveForceN).toBe(0);
    }
  });
});

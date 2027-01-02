import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createCampaign } from '../src/race/campaign';
import { decodeSave, encodeSave, type GameSnapshot } from '../src/storage/save';
import { createVehicleState, IDLE_INPUT, validateVehicleState, type VehicleState, VEHICLES } from '../src/vehicles';

const flat = { positions: new Float32Array([-50, 0, -50, 50, 0, -50, -50, 0, 100, 50, 0, 100]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
function snapshot(): GameSnapshot<VehicleState> {
  const carId = VEHICLES[0]!.id;
  return { schemaVersion: 1, releaseId: 'runtime-save-fixture', datasetId: 'synthetic-world', routeHash: 'synthetic-hash', campaign: createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 42 }), vehicle: createVehicleState(carId, { x: 0, y: .7, z: 0 }), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' };
}
// Produce a self-consistent, old-format file independently of encodeSave's validation.
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}
function envelope(s: GameSnapshot<VehicleState>): string {
  return JSON.stringify({ format: 'transcanada-race-save', version: 1, checksum: createHash('sha256').update(canonical(s)).digest('hex'), snapshot: s });
}

describe('G06/G12: angular velocity entering the real Rapier solver from a save', () => {
  it('rejects an integrity-valid save whose finite JS angular velocity overflows float32', async () => {
    const source = snapshot(); source.vehicle.angularVelocity = { x: 1e100, y: 0, z: 0 };
    expect(Number.isFinite(source.vehicle.angularVelocity.x)).toBe(true);
    expect(Number.isFinite(Math.fround(source.vehicle.angularVelocity.x))).toBe(false);
    // The former validator admitted this file. If it is loaded, demonstrate the actual solver boundary.
    if (validateVehicleState(source.vehicle)) {
      const loaded = await decodeSave<VehicleState>(envelope(source));
      const world = await PhysicsWorld.create(flat, null, loaded.vehicle);
      try { expect(Number.isFinite(world.body.angvel().x), `actual Rapier angular velocity: ${world.body.angvel().x}`).toBe(true); }
      finally { world.dispose(); }
    }
    await expect(decodeSave(envelope(source))).rejects.toMatchObject({ code: 'invalid' });
    await expect(encodeSave(source)).rejects.toMatchObject({ code: 'invalid' });
  });
  it('rejects the same corrupt angular velocity in a rival without affecting a valid player', async () => {
    const source = snapshot(); source.campaign.rivals[0]!.vehicle.angularVelocity = { x: 0, y: -1e100, z: 0 };
    expect(validateVehicleState(source.vehicle)).toBe(true);
    await expect(decodeSave(envelope(source))).rejects.toMatchObject({ code: 'invalid' });
  });
  it('restores normal recorded spin and legacy snapshots without an angular velocity field, then steps real physics', async () => {
    for (const spin of [{ x: .15, y: -.2, z: .1 }, undefined]) {
      const source = snapshot(); if (spin) source.vehicle.angularVelocity = spin;
      const loaded = await decodeSave<VehicleState>(await encodeSave(source));
      expect(loaded.vehicle.angularVelocity).toEqual(spin);
      const world = await PhysicsWorld.create(flat, null, loaded.vehicle);
      try {
        expect(world.body.angvel().x).toBeCloseTo(spin?.x ?? 0);
        for (let i = 0; i < 120; i++) world.step(IDLE_INPUT);
        expect(validateVehicleState(world.state)).toBe(true);
        expect(Object.values(world.body.angvel()).every(Number.isFinite)).toBe(true);
      } finally { world.dispose(); }
    }
  });
});

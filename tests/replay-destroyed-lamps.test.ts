import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../src/vehicles/definitions';
import { createVehicleState } from '../src/vehicles/state';
import { applyCollision } from '../src/vehicles/damage';
import type { VehicleState } from '../src/vehicles/types';
import { createCampaign } from '../src/race/campaign';
import { importReplay, ReplayRecorder, sampleReplay, type ReplayVehicle } from '../src/race/replay';
import { briefRecord, captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import { replayDestruction } from '../src/race/replay-destruction';
import { lightsOf } from '../src/render/vehicle-lights';

function record(vehicle: VehicleState, id = 'player'): ReplayVehicle {
  return { id, carId: vehicle.definitionId, x: 0, y: 1, z: 0, heading: 0, speedMps: 0, steer: 0,
    wheelAngle: 0, damage: vehicle.damage.body, paint: vehicle.cosmetics.paint };
}

function restore(vehicles: ReplayVehicle[], timeS = .1) {
  const campaign = createCampaign({ carId: vehicles[0]!.carId, vehicleIds: VEHICLES.map(v => v.id), seed: 17 });
  const recorder = new ReplayRecorder('fixture', 'fixture-hash');
  expect(recorder.record({ timeS, worldUtcMs: campaign.worldUtcMs, progressM: 0, weather: campaign.weather, events: [], vehicles })).toBe(true);
  return sampleReplay(importReplay(recorder.export(), 'fixture', 'fixture-hash'), timeS)!.vehicles;
}

describe('wreck lighting survives replay', () => {
  it('restores the actual wreck hazard lamps and extinguished beams from legacy player and traffic recordings', () => {
    const vehicle = createVehicleState(VEHICLES[0]!, { x: 0, y: 1, z: 0 });
    expect(applyCollision(vehicle, { deltaVMps: 60, side: 'front' })).toBe('violent-crash');
    expect(vehicle.destroyed).toBe(true);
    const player = { ...record(vehicle), presentation: captureVehiclePresentation(vehicle) };
    const traffic = briefRecord(record(vehicle, 'traffic-1'), vehicle);
    delete traffic.destroyed; // v1 recordings stored only the component damage.
    const restored = restore([player, traffic]);
    for (const item of restored) {
      expect(item).not.toHaveProperty('destroyed');
      const picture = replayVehicleState(item);
      expect(lightsOf(picture, 1, .1)).toEqual(lightsOf(vehicle, 1, .1));
      expect(lightsOf(picture, 1, .6)).toEqual(lightsOf(vehicle, 1, .6));
      expect(lightsOf(picture, 1, .1, 'none', true)).toEqual({ beam: 0, left: true, right: true });
    }
  });
  it('preserves true wrecks and near-total drivable cars after replay damage rounding', () => {
    const wreck = createVehicleState(VEHICLES[0]!, { x: 0, y: 1, z: 0 });
    expect(applyCollision(wreck, { deltaVMps: 60, side: 'front' })).toBe('violent-crash');
    const drivable = createVehicleState(VEHICLES[0]!, { x: 0, y: 1, z: 0 });
    expect(applyCollision(drivable, { deltaVMps: 2.8 + Math.sqrt(.99996 * 2600), side: 'front' })).toBe(null);
    expect(drivable.destroyed).toBe(false);
    const [a, b, c, d] = restore([
      { ...record(wreck), presentation: captureVehiclePresentation(wreck), ...replayDestruction(wreck) },
      briefRecord(record(wreck, 'traffic-1'), wreck),
      { ...record(drivable, 'rival-1'), presentation: captureVehiclePresentation(drivable), ...replayDestruction(drivable) },
      briefRecord(record(drivable, 'traffic-2'), drivable),
    ]);
    expect([a?.destroyed, b?.destroyed, c?.destroyed, d?.destroyed]).toEqual([true, true, false, false]);
    expect(c?.presentation?.damage.loss).toBe(1);
    expect(d?.hurt?.loss).toBe(1);
    for (const item of [a!, b!]) expect(lightsOf(replayVehicleState(item), 1, .1)).toEqual({ beam: 0, left: true, right: true });
    for (const item of [c!, d!]) expect(lightsOf(replayVehicleState(item), 1, .1)).toEqual({ beam: 1, left: false, right: false });
  });
  it('rejects a non-boolean wreck flag before consuming the frame', () => {
    const vehicle = createVehicleState(VEHICLES[0]!, { x: 0, y: 1, z: 0 });
    const bad = Object.assign(record(vehicle), { destroyed: 'yes' });
    expect(() => restore([bad])).toThrow(/wreck state/);
    expect(replayDestruction(vehicle)).toEqual({});
  });
  it('keeps headlights on in healthy legacy recordings', () => {
    const vehicle = createVehicleState(VEHICLES[0]!, { x: 0, y: 1, z: 0 });
    const [item] = restore([record(vehicle)]);
    expect(lightsOf(replayVehicleState(item!), 1, .1)).toEqual({ beam: 1, left: false, right: false });
  });
});

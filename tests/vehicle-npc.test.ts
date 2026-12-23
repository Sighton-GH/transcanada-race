import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, NPC_VEHICLES, validateVehicleState, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';
import { routeFollowingControl, PhysicalAgentCoordinator } from '../src/ai/physical-agents';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';

const surface = { positions: new Float32Array([-100, 0, -100, 100, 0, -100, -100, 0, 3000, 100, 0, 3000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
function straightRoute(): WorldRoute {
  const origin = { lat: 50, lon: -100, height: 0 }, frame = new LocalFrame(origin); let chainage = 0;
  const points = Array.from({ length: 61 }, (_, i) => ({ ...frame.toGlobal({ x: 0, y: 0, z: i * 40 }), chainage: 0, width: 12, sourceId: 'synthetic-npc-test' }));
  points.forEach((p, i) => { if (i) chainage += geodesicDistance(points[i - 1]!, p); p.chainage = chainage; });
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-npc-test', title: 'Synthetic NPC test', fullRouteComplete: false, elevationStatus: 'flat test', sourceIds: ['synthetic-npc-test'], origin, points });
}

describe('original ordinary civilian and fictional police dynamics', () => {
  it('keeps eight explicitly estimated NPC archetypes out of the ten-car player garage', () => {
    expect(NPC_VEHICLES).toHaveLength(8); expect(VEHICLES).toHaveLength(10);
    expect(NPC_VEHICLES.every(def => !VEHICLES.includes(def))).toBe(true);
    for (const def of NPC_VEHICLES) {
      expect(getVehicleDefinition(def.id)).toBe(def); expect(def.bodyStyle).not.toBe('hypercar');
      expect(def.sourcedParameters).toHaveLength(0); expect(def.reference.accelerationKind).toBe('estimate');
      expect(validateVehicleState(createVehicleState(def))).toBe(true);
    }
    const truck = getVehicleDefinition('traffic-truck'); expect(truck.lengthM).toBe(12); expect(truck.massKg).toBe(16000);
    expect(getVehicleDefinition('traffic-van').heightM).toBeGreaterThan(2);
    expect(getVehicleDefinition('police-electric').propulsion).toBe('electric');
    const rider = getVehicleDefinition('police-motorcycle'); expect(rider.bodyStyle).toBe('motorcycle'); expect(rider.massKg).toBeLessThan(500); expect(rider.emergencyRole).toBe('police');
    // The fast units are no faster than the player's own cars.
    for (const id of ['police-interceptor', 'police-motorcycle']) expect(getVehicleDefinition(id).stockTopSpeedMps, id).toBeLessThanOrEqual(Math.min(...VEHICLES.map(car => car.stockTopSpeedMps)));
  });
  it.each(NPC_VEHICLES)('settles and drives $id through the same suspension/powertrain/resource model', async def => {
    const state = createVehicleState(def, { x: 1.8, y: def.cogHeightM, z: 20 }), route = straightRoute();
    const world = await PhysicsWorld.create(surface, null, state);
    let progressM = 20, peakAcceleration = 0;
    try {
      for (let i = 0; i < 240; i++) world.step({ throttle: 0, brake: 1, steer: 0 });
      expect(Object.values(state.wheels).every(wheel => wheel.grounded)).toBe(true);
      expect(state.position.y).toBeCloseTo(def.cogHeightM, 1); expect(world.body.mass()).toBeCloseTo(def.massKg, 1);
      const maxAccelerationMps2 = def.bodyStyle === 'truck' ? .65 : def.bodyStyle === 'van' ? 1.4 : 2.2;
      for (let i = 0; i < 60 * 120; i++) {
        const control = routeFollowingControl(state, route, { progressM, laneOffsetM: 1.8, endM: route.length, targetSpeedMps: 15, maxAccelerationMps2 });
        world.step(control.input); peakAcceleration = Math.max(peakAcceleration, state.accelerationMps2);
        progressM = route.project(state.position.x, state.position.z, progressM, 100).chainage;
      }
      expect(progressM).toBeGreaterThan(400); expect(state.speedMps).toBeGreaterThan(12);
      expect(peakAcceleration).toBeLessThan(maxAccelerationMps2 + .6);
      expect(state.fuelUsedL + state.energyUsedKwh).toBeGreaterThan(0);
      expect(state.destroyed).toBe(false); expect(validateVehicleState(state)).toBe(true);
    } finally { world.dispose(); }
  });
  it('does not transport an externally integrated far actor a second time', async () => {
    const route = straightRoute(), player = createVehicleState('atlas-v16', { x: -20, y: .39, z: 0 });
    const world = await PhysicsWorld.create(surface, null, player);
    const coordinator = new PhysicalAgentCoordinator(world, route);
    const vehicle = createVehicleState('traffic-sedan', { x: 4, y: .6, z: 1500 });
    const actor = { id: 'traffic-persisted', kind: 'civilian' as const, vehicle, progressM: 1500, laneOffsetM: 1.8, direction: 1 as const,
      targetSpeedMps: 20, active: true, transportFarPose: false };
    try {
      coordinator.registerActor(actor);
      const context = { playerProgressM: 0, elapsedS: 0, routeMetadata: { id: route.id, hash: 'synthetic', lengthM: route.length, availableLengthM: route.length, complete: false } };
      coordinator.prepare([], context); world.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish([], context);
      actor.vehicle.position = { x: 4.4, y: .62, z: 1500.2 }; actor.vehicle.heading = .03; actor.progressM += .2; actor.vehicle.elapsedS += VEHICLE_FIXED_DT;
      const before = structuredClone(actor.vehicle); coordinator.synchronizeFar([]);
      expect(actor.vehicle).toEqual(before);
    } finally { coordinator.clear(); world.dispose(); }
  });
});

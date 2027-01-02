import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator, routeFollowingControl } from '../src/ai/physical-agents';
import { streamingDemand, stoppingCollisionSpan, sweptCollisionSpan } from '../src/app/swept-collision-span';
import type { PhysicalAgentContext, PhysicalRouteActor } from '../src/ai/physical-agents';
import { createRivals, stepRivals } from '../src/ai/rivals';
import type { RivalState, RouteMetadata } from '../src/race/types';
import { createVehicleState, getVehicleDefinition, requestService, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';
import type { RouteCoordinate } from '../src/world/route';

// Synthetic closed test geometry only. This file supplies no production Canadian geographic evidence.
const flat = { positions: new Float32Array([-3000, 0, -3000, 5000, 0, -3000, -3000, 0, 5000, 5000, 0, 5000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const owned: PhysicsWorld[] = [];
afterEach(() => { owned.splice(0).forEach(world => world.dispose()); });
function syntheticRoute(curved = false): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0;
  for (let s = 0; s <= 3000; s += 10) {
    const turnS = Math.max(0, Math.min(s - 100, 240)), heading = turnS / 240;
    const x = curved ? 240 * (1 - Math.cos(heading)) + Math.max(0, s - 340) * Math.sin(1) : 0;
    const z = curved ? Math.min(s, 100) + 240 * Math.sin(heading) + Math.max(0, s - 340) * Math.cos(1) : s;
    const geo = frame.toGlobal({ x, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 8, sourceId: 'synthetic-fixture' });
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-collision-ai-fixture', title: 'Synthetic physics fixture', fullRouteComplete: false, elevationStatus: 'flat test fixture', sourceIds: ['synthetic-fixture'], origin, points });
}
function metadata(route: WorldRoute): RouteMetadata { return { id: route.id, hash: 'synthetic-not-production', lengthM: route.length, availableLengthM: route.length, complete: false, roadSpeedMps: 25, servicePointsM: [600] }; }
function place(rival: RivalState, route: WorldRoute, progressM: number, offset = 1.8): void {
  const sample = route.sample(progressM), def = getVehicleDefinition(rival.carId);
  rival.status = 'racing'; rival.progressM = progressM; rival.releaseS = 0;
  rival.vehicle.position = { x: sample.x + Math.cos(sample.heading) * offset, y: sample.y + def.cogHeightM, z: sample.z - Math.sin(sample.heading) * offset };
  rival.vehicle.heading = sample.heading;
}
async function setup(curved = false, options = {}) {
  const route = syntheticRoute(curved), state = createVehicleState('atlas-v16', { x: -20, y: .39, z: 0 });
  const physics = await PhysicsWorld.create(flat, null, state); owned.push(physics);
  const coordinator = new PhysicalAgentCoordinator(physics, route, options);
  const rivals = createRivals(['aurora-e']).slice(0, 1); place(rivals[0]!, route, 20);
  const context: PhysicalAgentContext = { playerProgressM: 0, elapsedS: 0, routeMetadata: metadata(route), environment: { grip: 1 } };
  return { route, physics, coordinator, rivals, context };
}
function tick(fixture: Awaited<ReturnType<typeof setup>>, stepFar = true): void {
  const { coordinator, rivals, physics, context } = fixture;
  coordinator.prepare(rivals, context); physics.step({ throttle: 0, brake: 1, steer: 0 });
  coordinator.finish(rivals, context);
  context.elapsedS += VEHICLE_FIXED_DT;
  if (stepFar) stepRivals(rivals, VEHICLE_FIXED_DT, context.elapsedS, { ...context.routeMetadata, physicalRivalIds: coordinator.physicalRivalIds }, 1, coordinator.physicalRivalIds);
  coordinator.synchronizeFar(rivals);
}

describe('persistent physical actor coordinator (synthetic actual-Rapier integration)', () => {
  it('releases a physical rival whose station connection is interrupted by movement', async () => {
    const f = await setup(); const r = f.rivals[0]!;
    tick(f);
    r.status = 'servicing'; r.nextServiceM = r.progressM; r.vehicle.batteryKwh = 10;
    expect(requestService(r.vehicle, 'stationary')).toBe(true);
    r.vehicle.service.phase = 'connecting';
    f.coordinator.getPhysicalActor(r.id)!.body.setLinvel({ x: 0, y: 0, z: 2 }, true);
    tick(f);
    expect(r.vehicle.service.phase).toBe('cancelled');
    expect(r.status).toBe('racing');
    expect(r.history.at(-1)?.kind).toBe('service-interrupted');
    for (let i = 0; i < 15 * 120 && !r.history.some(h => h.kind === 'service-start'); i++) tick(f);
    expect(r.history.some(h => h.kind === 'service-start')).toBe(true);
    expect(r.status).toBe('servicing');
  });
  it('does not hold a physical rival to a missed station behind it', async () => {
    const f = await setup(); const r = f.rivals[0]!;
    f.context.routeMetadata.servicePointsM = [0, 600];
    r.nextServiceM = 0; r.vehicle.batteryKwh = 10; r.energy = .1;
    for (let i = 0; i < 120; i++) tick(f);
    expect(r.nextServiceM).toBe(600);
    expect(r.progressM).toBeGreaterThan(20.2);
    expect(r.vehicle.service.phase).toBe('idle');
  });
  it('advances each nearby rival exactly once and copies authoritative resources into campaign snapshots', async () => {
    const f = await setup(); const rival = f.rivals[0]!;
    for (let i = 0; i < 1200; i++) tick(f);
    expect(rival.vehicle.elapsedS).toBeCloseTo(10, 7);
    expect(rival.vehicle.elapsedS).toBeCloseTo(f.physics.state.elapsedS, 7);
    expect(rival.progressM).toBeGreaterThan(180); expect(rival.speedMps).toBeGreaterThan(20);
    expect(rival.vehicle.batteryKwh).toBeLessThan(getVehicleDefinition(rival.carId).batteryCapacityKwh);
    expect(rival.vehicle.energyUsedKwh).toBeGreaterThan(0);
    expect(rival.vehicle).toBe(f.coordinator.states.get(rival.id));
    f.coordinator.synchronize(f.rivals);
    const saved = structuredClone(rival);
    expect(saved.vehicle.position).toEqual(f.coordinator.getPhysicalActor(rival.id)!.state.position);
    expect(saved.vehicle.rotation).toEqual(f.coordinator.getPhysicalActor(rival.id)!.state.rotation);
  });
  it('steers through a curved road using tire forces with bounded lane error and no transform writes', async () => {
    const f = await setup(true); tick(f);
    const body = f.coordinator.getPhysicalActor(f.rivals[0]!.id)!.body;
    const teleport = vi.spyOn(body, 'setTranslation'), rotate = vi.spyOn(body, 'setRotation');
    let maxLaneError = 0;
    for (let i = 0; i < 3600; i++) {
      tick(f); const rival = f.rivals[0]!;
      const p = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 50);
      maxLaneError = Math.max(maxLaneError, Math.abs(p.lateral - 1.8));
    }
    expect(f.rivals[0]!.progressM).toBeGreaterThan(550);
    expect(f.rivals[0]!.vehicle.heading).toBeCloseTo(1, 1);
    expect(maxLaneError).toBeLessThan(1.1);
    expect(f.rivals[0]!.vehicle.destroyed).toBe(false);
    expect(teleport).not.toHaveBeenCalled(); expect(rotate).not.toHaveBeenCalled();
  });
  it('preserves full pose, damage, resources and tuning on demotion/re-promotion with hysteresis', async () => {
    const f = await setup(false, { visibleRadiusM: 50, promotionRadiusM: 150, demotionRadiusM: 250 });
    const rival = f.rivals[0]!; rival.vehicle.damage.body = .17; rival.vehicle.nitro = 47;
    for (let i = 0; i < 120; i++) tick(f);
    const before = structuredClone(rival.vehicle);
    const farPlayer = createVehicleState('atlas-v16', { x: -20, y: .39, z: 1000 });
    f.physics.setVehicle(farPlayer); f.context.playerProgressM = 1000;
    tick(f, false);
    expect(f.coordinator.states.size).toBe(0); expect(rival.vehicle).toEqual(before);
    // Out of sight, the rival may become a body again only outside the 50 m view radius.
    const nearPlayer = createVehicleState('atlas-v16', { x: -20, y: .39, z: rival.progressM + 100 });
    f.physics.setVehicle(nearPlayer); f.context.playerProgressM = rival.progressM + 100;
    f.coordinator.prepare(f.rivals, f.context);
    expect(f.coordinator.states.get(rival.id)).toEqual(before);
    f.physics.step({ throttle: 0, brake: 1, steer: 0 }); f.coordinator.finish(f.rivals, f.context);
    expect(f.coordinator.counts.promotions).toBe(2); expect(f.coordinator.counts.demotions).toBe(1);
    expect(rival.vehicle.damage.body).toBe(before.damage.body);
  });
  it('G09 a wreck whose road is unloaded goes back to the far state on the road instead of falling for ever', async () => {
    const f = await setup(false, { visibleRadiusM: 50, promotionRadiusM: 150, demotionRadiusM: 250 }), rival = f.rivals[0]!;
    for (let i = 0; i < 120; i++) tick(f);
    const handle = f.coordinator.getPhysicalActor(rival.id)!, fuel = handle.state.batteryKwh;
    rival.status = 'failed'; const progress = rival.progressM;
    // Nothing under it: moved past the edge of the ground, as when its tile is dropped.
    const agent = (f.physics as unknown as { agents: Map<string, { body: { translation(): { x: number; y: number; z: number }; setTranslation(p: object, wake: boolean): void } }> }).agents.get(rival.id)!;
    agent.body.setTranslation({ ...agent.body.translation(), y: -1 }, true);
    let lowest = 0;
    for (let i = 0; i < 120 * 8; i++) { tick(f, false); lowest = Math.min(lowest, rival.vehicle.position.y); }
    expect(lowest).toBeLessThan(-25); expect(lowest).toBeGreaterThan(-35); expect(f.coordinator.counts.demotions).toBe(1);
    expect(rival.vehicle.position.y).toBeCloseTo(f.route.sample(rival.progressM).y + getVehicleDefinition(rival.carId).cogHeightM, 1);
    expect(Math.abs(rival.vehicle.speedMps)).toBeLessThan(.5); expect(rival.vehicle.batteryKwh).toBeCloseTo(fuel, 0); expect(Math.abs(rival.progressM - progress)).toBeLessThan(40);
  });
  it('G09 never turns a car that was out of sight into a body inside the view radius', async () => {
    const f = await setup(false, { visibleRadiusM: 50, promotionRadiusM: 150, demotionRadiusM: 250 });
    const rival = f.rivals[0]!;
    tick(f); expect(f.coordinator.states.has(rival.id)).toBe(true); // In view from the start (a grid or a restore): a body at once.
    for (let i = 0; i < 120; i++) tick(f);
    f.physics.setVehicle(createVehicleState('atlas-v16', { x: -20, y: .39, z: 1000 })); f.context.playerProgressM = 1000;
    tick(f, false); expect(f.coordinator.states.has(rival.id)).toBe(false);
    // The player arrives right beside the far car: it stays with the far integrator, unseen and without collision.
    f.physics.setVehicle(createVehicleState('atlas-v16', { x: -20, y: .39, z: rival.progressM + 10 })); f.context.playerProgressM = rival.progressM + 10;
    for (let i = 0; i < 12; i++) tick(f, false);
    expect(f.coordinator.states.has(rival.id)).toBe(false); expect(f.coordinator.counts.promotions).toBe(1);
    expect(f.coordinator.counts.deferredInView).toBeGreaterThan(0);
    expect(f.coordinator.events.find(event => event.kind === 'view-blocked')).toMatchObject({ id: rival.id });
    // Out of view again, within the promotion radius: now it may become a body.
    f.physics.setVehicle(createVehicleState('atlas-v16', { x: -20, y: .39, z: rival.progressM + 100 })); f.context.playerProgressM = rival.progressM + 100;
    tick(f, false); expect(f.coordinator.states.has(rival.id)).toBe(true);
    const promoted = f.coordinator.events.filter(event => event.kind === 'promoted');
    expect(promoted).toHaveLength(2); expect(promoted[1]!.separationM).toBeGreaterThan(50);
  });
  it('D03 lines up every rival as a body at once, and holds them on the grid until GO', async () => {
    const f = await setup(false, { maxPromotionsPerTick: 2 }), rivals = createRivals(VEHICLES.map(v => v.id));
    rivals.forEach((rival, i) => place(rival, f.route, 30 + Math.floor(i / 2) * 8, i % 2 ? -1.8 : 1.8));
    expect(f.coordinator.promoteGrid(rivals, f.context)).toBe(15);
    expect(f.coordinator.counts.promotions).toBe(15); expect(f.coordinator.counts.deferredByBudget).toBe(0);
    const grid = rivals.map(rival => ({ ...rival.vehicle.position }));
    f.context.startHold = true;
    for (let i = 0; i < 240; i++) { f.coordinator.prepare(rivals, f.context); f.physics.step({ throttle: 0, brake: 1, steer: 0 }); f.coordinator.finish(rivals, f.context); }
    rivals.forEach((rival, i) => expect(Math.hypot(rival.vehicle.position.x - grid[i]!.x, rival.vehicle.position.z - grid[i]!.z), rival.id).toBeLessThan(.05));
    // At GO the front row leaves first and each row behind follows as its gap opens.
    f.context.startHold = false;
    for (let i = 0; i < 720; i++) { f.coordinator.prepare(rivals, f.context); f.physics.step({ throttle: 0, brake: 1, steer: 0 }); f.coordinator.finish(rivals, f.context); f.context.elapsedS += VEHICLE_FIXED_DT; }
    expect(Math.min(...rivals.map((rival, i) => rival.vehicle.position.z - grid[i]!.z))).toBeGreaterThan(1.5);
    expect(Math.max(...rivals.map((rival, i) => rival.vehicle.position.z - grid[i]!.z))).toBeGreaterThan(30);
    expect(f.coordinator.counts.promotions).toBe(15);
  });
  it('keeps the full state of a nearby actor until its whole swept span has collision', async () => {
    const f = await setup();
    const rival = f.rivals[0]!;
    rival.vehicle.speedMps = -30;
    rival.vehicle.lateralSpeedMps = 9;
    rival.vehicle.damage.body = .2;
    rival.vehicle.nitro = 37;
    const before = structuredClone(rival.vehicle);
    let installedEnd = rival.progressM + .1;
    f.context.hasPromotionCoverage = (state, progressM) => {
      const p = f.route.project(state.position.x, state.position.z, progressM, 40);
      const span = sweptCollisionSpan(f.route, state, p);
      expect(span.startChainage).toBeLessThan(progressM - 2);
      expect(span.endChainage).toBeGreaterThan(progressM + 2);
      return span.endChainage <= installedEnd;
    };
    const reversedProjection = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 40);
    expect(streamingDemand({ ...rival.vehicle, heading: reversedProjection.sample.heading + Math.PI, speedMps: 25, lateralSpeedMps: 0 }, reversedProjection, 1, 2).velocityMps).toBeCloseTo(-25);
    const airborne={...rival.vehicle,heading:reversedProjection.sample.heading+Math.PI,speedMps:25,lateralSpeedMps:0,damage:{...rival.vehicle.damage,brakes:.6},wheels:structuredClone(rival.vehicle.wheels)};
    for(const wheel of Object.values(airborne.wheels))wheel.grounded=false;
    const footprint=sweptCollisionSpan(f.route,airborne,reversedProjection), stop=stoppingCollisionSpan(f.route,airborne,reversedProjection,1,1);
    expect(stop.endChainage).toBe(footprint.endChainage);
    expect(stop.startChainage).toBe(0);
    expect(streamingDemand(rival.vehicle, reversedProjection, .5, 2).brakingDecelerationMps2).toBeLessThan(streamingDemand(rival.vehicle, reversedProjection, 1, 2).brakingDecelerationMps2);
    tick(f, false);
    expect(f.physics.agentCount).toBe(0);
    expect(rival.vehicle).toEqual(before);
    expect(f.coordinator.events.map(event => event.kind)).toEqual(['coverage-blocked']);
    installedEnd = rival.progressM + 20;
    f.coordinator.prepare(f.rivals, f.context);
    expect(f.coordinator.getPhysicalActor(rival.id)?.state).toEqual(before);
    f.physics.step({ throttle: 0, brake: 1, steer: 0 }); f.coordinator.finish(f.rivals, f.context);
    expect(f.physics.agentCount).toBe(1);
  });
  it('bounds promotions and bodies, defers overlapping spawns, and never resets rejected state', async () => {
    const f = await setup(false, { maxActors: 2, maxPromotionsPerTick: 1 });
    f.rivals = createRivals(['aurora-e']).slice(0, 3);
    f.rivals.forEach((r, index) => place(r, f.route, 20 + index * 30));
    tick(f); expect(f.coordinator.states.size).toBe(1);
    tick(f); expect(f.coordinator.states.size).toBe(2); expect(f.physics.agentCount).toBe(2);
    for (let i = 0; i < 10; i++) tick(f);
    expect(f.physics.agentCount).toBe(2); expect(f.coordinator.counts.deferredByBudget).toBeGreaterThan(0);
    f.coordinator.clear(f.rivals); expect(f.physics.agentCount).toBe(0);
    const overlap = f.rivals[0]!;
    overlap.vehicle = structuredClone(f.physics.state); overlap.carId = overlap.vehicle.definitionId;
    const preserved = structuredClone(overlap.vehicle); f.rivals = [overlap];
    tick(f, false);
    expect(f.coordinator.states.size).toBe(0); expect(overlap.vehicle).toEqual(preserved);
    expect(f.coordinator.counts.rejectedSpawns).toBeGreaterThan(0);
  });
  it('G09 a car that gives its body up to make room does not get it straight back, step after step', async () => {
    const f = await setup(false, { maxActors: 10, visibleRadiusM: 150, promotionRadiusM: 400, demotionRadiusM: 700 }); f.rivals = [];
    const cars = [60, 90, 120].map((progressM, i): PhysicalRouteActor => {
      const at = f.route.sample(progressM), vehicle = createVehicleState('longbow-gt', { x: at.x + 1.8, y: getVehicleDefinition('longbow-gt').cogHeightM, z: at.z }); vehicle.heading = at.heading; vehicle.speedMps = 25;
      return { id: `traffic-${i}`, kind: 'civilian', vehicle, progressM, laneOffsetM: 1.8, direction: 1, targetSpeedMps: 25, active: true };
    });
    for (const car of cars) f.coordinator.registerActor(car);
    for (let i = 0; i < 120 * 9; i++) tick(f);
    expect(Math.max(...cars.map(car => car.progressM))).toBeGreaterThan(190); expect(f.coordinator.counts.demotions).toBeGreaterThan(0);
    expect(f.coordinator.counts.promotions).toBeLessThan(6);
  });
  it('maintains detached far poses on the route and preserves unchanged saved 3D pose exactly', async () => {
    const f = await setup(true, { visibleRadiusM: 50, promotionRadiusM: 100, demotionRadiusM: 200 });
    const rival = f.rivals[0]!; place(rival, f.route, 1600); rival.vehicle.speedMps = 24;
    rival.vehicle.damage.body = .2; rival.vehicle.batteryKwh = 70;
    for (let i = 0; i < 120; i++) tick(f);
    expect(f.coordinator.states.size).toBe(0);
    const projected = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 60);
    expect(projected.chainage).toBeCloseTo(rival.progressM, 2);
    expect(projected.lateral).toBeCloseTo(1.8, 2);
    expect(rival.vehicle.damage.body).toBe(.2); expect(rival.vehicle.batteryKwh).toBeLessThan(70);
    const saved = structuredClone(rival.vehicle); f.coordinator.synchronizeFar(f.rivals);
    expect(rival.vehicle).toEqual(saved);
  });
  it('detects lifecycle misuse instead of silently double-stepping or saving half a tick', async () => {
    const f = await setup(); f.coordinator.prepare(f.rivals, f.context);
    expect(() => f.coordinator.prepare(f.rivals, f.context)).toThrow(/already prepared/);
    expect(() => f.coordinator.finish(f.rivals, f.context)).toThrow(/exactly one/);
    f.physics.step({ throttle: 0, brake: 1, steer: 0 }); f.coordinator.finish(f.rivals, f.context);
    expect(() => f.coordinator.finish(f.rivals, f.context)).toThrow(/exactly one/);
  });
  it('safely tears down a prepared or failed physics tick and can start another campaign', async () => {
    const f = await setup(); f.coordinator.prepare(f.rivals, f.context);
    const before = structuredClone(f.rivals[0]!.vehicle);
    expect(() => f.physics.step({ throttle: 0, brake: 1, steer: 0 }, {}, 1 / 60)).toThrow(/fixed/);
    expect(() => f.coordinator.clear(f.rivals)).not.toThrow();
    expect(f.physics.agentCount).toBe(0); expect(f.coordinator.states.size).toBe(0);
    expect(f.rivals[0]!.vehicle.position.x).toBeCloseTo(before.position.x, 6);
    expect(f.rivals[0]!.vehicle.position.y).toBeCloseTo(before.position.y, 6);
    expect(f.rivals[0]!.vehicle.position.z).toBeCloseTo(before.position.z, 6);
    expect(f.rivals[0]!.vehicle.batteryKwh).toBe(before.batteryKwh);
    tick(f); expect(f.physics.agentCount).toBe(1);
  });
  it('rejects an ambiguous branch projection that would grant untraversed race progress', async () => {
    const f = await setup(); f.coordinator.prepare(f.rivals, f.context);
    f.physics.step({ throttle: 0, brake: 1, steer: 0 });
    const rival = f.rivals[0]!, before = rival.progressM, pose = structuredClone(rival.vehicle.position);
    const normalProjection = f.route.project.bind(f.route);
    vi.spyOn(f.route, 'project').mockImplementation((x, z, previous, radius) => ({ ...normalProjection(x, z, previous, radius), chainage: before + 40 }));
    f.coordinator.finish(f.rivals, f.context);
    expect(rival.progressM).toBe(before); expect(rival.vehicle.position).toEqual(pose);
    expect(f.coordinator.counts.rejectedProjections).toBe(1);
    expect(f.coordinator.events.at(-1)?.kind).toBe('projection-rejected');
  });
  it('has a police car that comes into range right behind a slower car brake for it first', async () => {
    const f = await setup(); f.rivals = [];
    const unit = (id: string, kind: 'police' | 'civilian', model: string, z: number, speedMps: number): PhysicalRouteActor => {
      const vehicle = createVehicleState(model, { x: 1.8, y: getVehicleDefinition(model).cogHeightM, z }); vehicle.speedMps = speedMps;
      return { id, kind, vehicle, progressM: z, laneOffsetM: 1.8, direction: 1, targetSpeedMps: speedMps, active: true };
    };
    const police = unit('police-1', 'police', 'police-interceptor', 180, 73), car = unit('traffic-1', 'civilian', 'traffic-sedan', 200, 24);
    f.coordinator.registerActor(police); f.coordinator.registerActor(car);
    for (let i = 0; i < 600; i++) tick(f);
    expect(car.vehicle.damage.structure).toBe(0); expect(police.vehicle.damage.structure).toBe(0); expect(police.progressM).toBeGreaterThan(250);
  });
  it('supports a generic oncoming dynamic actor and preserves its state on explicit removal', async () => {
    const f = await setup(); f.rivals = [];
    const vehicle = createVehicleState('longbow-gt', { x: -1.8, y: getVehicleDefinition('longbow-gt').cogHeightM, z: 200 }); vehicle.heading = Math.PI;
    const actor: PhysicalRouteActor = { id: 'test-unit', kind: 'police', vehicle, progressM: 200, laneOffsetM: -1.8, direction: -1, targetSpeedMps: 15, active: true };
    f.coordinator.registerActor(actor);
    for (let i = 0; i < 600; i++) tick(f);
    expect(actor.progressM).toBeLessThan(170); expect(actor.vehicle.speedMps).toBeGreaterThan(10);
    expect(f.coordinator.getPhysicalActor(actor.id)!.body.isDynamic()).toBe(true);
    const state = structuredClone(actor.vehicle), removed = f.coordinator.unregisterActor(actor.id);
    expect(removed).toEqual(state); expect(f.physics.agentCount).toBe(0);
  });
  it('on a divided freeway passes a slow car in the left lane and moves back right', async () => {
    const f = await setup(); const rival = f.rivals[0]!;
    f.context.routeMetadata = { ...f.context.routeMetadata, trafficLanes: [
      { id: 0, direction: 1, speedLimitMps: 25, widthM: 3.6 }, { id: 1, direction: 1, speedLimitMps: 30, widthM: 3.6 }] };
    place(rival, f.route, 20, 1.76);
    const s = f.route.sample(150), def = getVehicleDefinition('longbow-gt');
    const vehicle = createVehicleState('longbow-gt', { x: s.x + 1.76, y: def.cogHeightM, z: s.z }); vehicle.heading = s.heading;
    const slow: PhysicalRouteActor = { id: 'slow-van', kind: 'civilian', vehicle, progressM: 150, laneOffsetM: 1.76, direction: 1, targetSpeedMps: 8, active: true };
    f.coordinator.registerActor(slow);
    let leftmost = Infinity;
    for (let i = 0; i < 120 * 30; i++) {
      tick(f);
      const p = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 50);
      leftmost = Math.min(leftmost, p.lateral);
    }
    expect(rival.progressM).toBeGreaterThan(slow.progressM + 60);
    expect(leftmost).toBeLessThan(-1);
    const end = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 50);
    expect(end.lateral).toBeGreaterThan(1);
    expect(f.physics.impactCount).toBe(0);
    expect(rival.vehicle.damage.structure).toBe(0);
  });
  it('uses visible lead vehicles to brake with a finite headway rather than clipping route distance', async () => {
    const f = await setup(); const rival = f.rivals[0]!;
    const p = f.route.sample(110), player = createVehicleState('atlas-v16', { x: p.x + 1.8, y: .39, z: p.z });
    f.physics.setVehicle(player); f.context.playerProgressM = 110;
    let smallestGap = Infinity;
    for (let i = 0; i < 3600; i++) { tick(f); smallestGap = Math.min(smallestGap, f.physics.state.position.z - rival.vehicle.position.z - 5); }
    expect(smallestGap).toBeGreaterThan(1); expect(Math.abs(rival.vehicle.speedMps)).toBeLessThan(.5);
    expect(f.physics.impactCount).toBe(0); expect(rival.progressM).toBeGreaterThan(70);
  });
  it('keeps all ten original dynamics archetypes on the same curved fixture without special AI physics', async () => {
    for (const def of VEHICLES) {
      const f = await setup(true); const rival = f.rivals[0]!;
      rival.carId = def.id; rival.vehicle = createVehicleState(def.id); place(rival, f.route, 20);
      let peakLaneError = 0;
      for (let i = 0; i < 2400; i++) {
        tick(f); const projection = f.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 60);
        peakLaneError = Math.max(peakLaneError, Math.abs(projection.lateral - 1.8));
      }
      expect(rival.progressM, def.id).toBeGreaterThan(350);
      expect(peakLaneError, def.id).toBeLessThan(1.3);
      expect(rival.vehicle.destroyed, def.id).toBe(false);
    }
  });
  it('clears every managed body on explicit reset even when the replacement cast has different IDs', async () => {
    const f = await setup(); tick(f); expect(f.physics.agentCount).toBe(1);
    f.coordinator.clear([]); expect(f.physics.agentCount).toBe(0); expect(f.coordinator.states.size).toBe(0);
  });
  it('previews a curve and honors reduced road grip when choosing a speed target', () => {
    const route = syntheticRoute(true), state = createVehicleState('aurora-e');
    const p = route.sample(80); state.position = { x: p.x + 1.8, y: .5, z: p.z }; state.speedMps = 50;
    const plan = { progressM: 80, laneOffsetM: 1.8, targetSpeedMps: 80, endM: route.length };
    const dry = routeFollowingControl(state, route, { ...plan, grip: 1 });
    const wet = routeFollowingControl(state, route, { ...plan, grip: .45 });
    expect(dry.targetSpeedMps).toBeLessThan(45); expect(wet.targetSpeedMps).toBeLessThan(dry.targetSpeedMps);
    const def = getVehicleDefinition(state.definitionId);
    const commandedBrakeAcceleration = wet.input.brake * def.maxBrakeForceN / def.massKg;
    expect(commandedBrakeAcceleration).toBeGreaterThan(1);
    expect(commandedBrakeAcceleration).toBeLessThan(def.tyreGrip * .45 * 9.80665);
    expect(wet.input.throttle).toBe(0);
  });
});

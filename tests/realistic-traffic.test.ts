import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { WorldActorManager, createWorldActors, type WorldGroundActor } from '../src/ai/world-actors';
import { createTraffic, desiredTrafficSpeedMps, DIVIDED_FREEWAY_LANES, trySpawnTraffic } from '../src/ai/traffic';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { carriagewayLayout } from '../src/world/carriageway';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT, VEHICLES } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

// G09 traffic. Synthetic straight divided carriageway; no real Canadian traffic counts are claimed.
describe('realistic civilian traffic', () => {
  it('is mostly cars with a fifth heavy trucks, cars a little over the limit, trucks governed and kept right', () => {
    const state = createTraffic(5, { maxAgents: 96 }), env = { playerProgressM: 0, routeLengthM: 2_000_000, availableLengthM: 2_000_000, lanes: DIVIDED_FREEWAY_LANES };
    const fast = DIVIDED_FREEWAY_LANES[1]!;
    for (let i = 0; i < 400 && state.agents.length < 96; i++) trySpawnTraffic(state, fast, 1000 + i * 2000, env);
    const kinds = (k: string) => state.agents.filter(a => a.kind === k);
    const trucks = kinds('truck'), cars = [...kinds('sedan'), ...kinds('estate')];
    expect(trucks.length / state.agents.length).toBeGreaterThan(.1); expect(trucks.length / state.agents.length).toBeLessThan(.32);
    expect(cars.length / state.agents.length).toBeGreaterThan(.55);
    // Trucks and vans enter the slow (right) lane even when the fast lane was picked.
    expect([...trucks, ...kinds('van')].every(a => a.lane === 0)).toBe(true);
    expect(trucks.every(a => a.desiredSpeedMps <= 105 / 3.6 + 1e-9)).toBe(true);
    const mean = cars.reduce((sum, a) => sum + a.desiredSpeedMps, 0) / cars.length;
    expect(mean).toBeGreaterThan(fast.speedLimitMps); expect(mean).toBeLessThan(fast.speedLimitMps * 1.12);
    expect(desiredTrafficSpeedMps('sedan', 30, 1)).toBeLessThanOrEqual(30 * 1.12 + 1e-9);
  });

  const owned: PhysicsWorld[] = [];
  afterEach(() => owned.splice(0).forEach(world => world.dispose()));
  function route(): WorldRoute {
    const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
    let chainage = 0;
    for (let z = 0; z <= 6000; z += 20) { const geo = frame.toGlobal({ x: 0, y: 0, z }); if (points.length) chainage += geodesicDistance(points.at(-1)!, geo); points.push({ ...geo, chainage, width: 11, sourceId: 'synthetic-divided' }); }
    return new WorldRoute({ schemaVersion: 1, id: 'synthetic-divided', title: 'Divided carriageway fixture', fullRouteComplete: false, elevationStatus: 'flat', sourceIds: ['fixture'], origin, points });
  }
  function civilian(r: WorldRoute, id: string, model: WorldGroundActor['model'], progressM: number, lane: number, speedMps: number): WorldGroundActor {
    const carId = `traffic-${model}`, def = getVehicleDefinition(carId), s = r.sample(progressM), offset = carriagewayLayout(11).laneCentresM[lane]!;
    const vehicle = createVehicleState(carId, { x: s.x + offset, y: s.y + def.cogHeightM + .12, z: s.z }); vehicle.speedMps = speedMps;
    return { id, kind: 'civilian', model, vehicle, progressM, direction: 1, lane, laneOffsetM: offset, targetSpeedMps: speedMps, initialTargetSpeedMps: speedMps, active: true, headwayS: 1.8, maxAccelerationMps2: 2.2,
      transportFarPose: false, status: 'cruising', bornS: 0, emergencyLights: false, lightPhaseS: 0, damageRecorded: 0, lastImpactS: 0, history: [] };
  }
  it('passes a slow truck on the left when the lane is clear, then moves back right, without touching it', async () => {
    const r = route(), s = r.sample(1900), player = createVehicleState('atlas-v16', { x: s.x + carriagewayLayout(11).laneCentresM[0]!, y: s.y + .51, z: s.z });
    const campaign = createCampaign({ carId: player.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 3, mode: 'free-drive' });
    campaign.progressM = 1900; campaign.validatedProgressM = 1900; campaign.traffic.density = 0; for (const rival of campaign.rivals) rival.releaseS = 100_000;
    const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 7000, 1000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
    const physics = await PhysicsWorld.create(flat, null, player); owned.push(physics);
    const coordinator = new PhysicalAgentCoordinator(physics, r, { maxActors: 8, maxPromotionsPerTick: 2 }), manager = new WorldActorManager(coordinator, r, { terrainHeightAt: () => 0 });
    const context: PhysicalAgentContext = { playerProgressM: 1900, elapsedS: 0, environment: { grip: 1 },
      routeMetadata: { id: r.id, hash: 'fixture', lengthM: r.length, availableLengthM: r.length, complete: false, progressIsContinuous: true, roadSpeedMps: 25, trafficLanes: DIVIDED_FREEWAY_LANES } };
    campaign.worldActors = createWorldActors(3);
    const truck = civilian(r, 'traffic-90', 'truck', 2150, 0, 19), car = civilian(r, 'traffic-91', 'sedan', 2060, 0, 31);
    campaign.worldActors.ground.push(truck, car);
    let leftAt = -1, passedAt = -1, backAt = -1;
    for (let tick = 0; tick < 120 * 45; tick++) {
      context.playerProgressM = campaign.progressM; context.elapsedS = campaign.elapsedS;
      manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context); physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
      stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM: campaign.progressM, speedMps: 0, distanceDeltaM: 0, onRoad: true, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident }, { ...context.routeMetadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
      const t = tick * VEHICLE_FIXED_DT;
      if (leftAt < 0 && car.lane === 1) leftAt = t;
      if (leftAt >= 0 && passedAt < 0 && car.progressM > truck.progressM + 15) passedAt = t;
      if (passedAt >= 0 && backAt < 0 && car.lane === 0) backAt = t;
    }
    const summary = JSON.stringify({ leftAt, passedAt, backAt, car: car.progressM, truck: truck.progressM, carDamage: car.vehicle.damage.structure, truckDamage: truck.vehicle.damage.structure });
    expect(leftAt, summary).toBeGreaterThanOrEqual(0); expect(passedAt, summary).toBeGreaterThan(leftAt); expect(backAt, summary).toBeGreaterThan(passedAt);
    expect(car.vehicle.damage.structure, summary).toBe(0); expect(truck.vehicle.damage.structure).toBe(0);
    // It came back in ahead of the truck, not into it.
    expect(car.progressM - truck.progressM).toBeGreaterThan(25);
  }, 120_000);
  it('passes as usual in a new drive, or back at a checkpoint, after a long drive', async () => {
    const r = route(), s = r.sample(1900), player = createVehicleState('atlas-v16', { x: s.x + carriagewayLayout(11).laneCentresM[0]!, y: s.y + .51, z: s.z });
    const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 7000, 1000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
    const physics = await PhysicsWorld.create(flat, null, player); owned.push(physics);
    const coordinator = new PhysicalAgentCoordinator(physics, r, { maxActors: 8, maxPromotionsPerTick: 2 }), manager = new WorldActorManager(coordinator, r, { terrainHeightAt: () => 0 });
    /** Seconds until the car goes left to pass the truck, in a drive that has already lasted `elapsedS`. */
    const passes = (elapsedS: number) => {
      const campaign = createCampaign({ carId: player.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 3, mode: 'free-drive' }); campaign.traffic.density = 0; campaign.elapsedS = elapsedS;
      const context: PhysicalAgentContext = { playerProgressM: 1900, elapsedS, environment: { grip: 1 },
        routeMetadata: { id: r.id, hash: 'fixture', lengthM: r.length, availableLengthM: r.length, complete: false, progressIsContinuous: true, roadSpeedMps: 25, trafficLanes: DIVIDED_FREEWAY_LANES } };
      campaign.worldActors = createWorldActors(3, elapsedS);
      const car = civilian(r, 'traffic-91', 'sedan', 2060, 0, 31); campaign.worldActors.ground.push(civilian(r, 'traffic-90', 'truck', 2150, 0, 19), car);
      let at = -1;
      for (let tick = 0; tick < 120 * 20 && at < 0; tick++) {
        campaign.elapsedS = context.elapsedS = elapsedS + tick * VEHICLE_FIXED_DT;
        manager.beforePhysics(campaign, context); coordinator.prepare([], context); physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish([], context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
        if (car.lane === 1) at = tick * VEHICLE_FIXED_DT;
      }
      manager.reset(); coordinator.clear([]);
      return at;
    };
    const first = passes(5000); expect(first).toBeGreaterThanOrEqual(0);
    expect(passes(0)).toBeCloseTo(first, 0);
  });
  it('keeps every car driving when the player comes off the divided highway onto a two-way road', async () => {
    const r = route(), s = r.sample(1900), player = createVehicleState('atlas-v16', { x: s.x + carriagewayLayout(11).laneCentresM[0]!, y: s.y + .51, z: s.z });
    r.twoWayAt = chainage => chainage > 2000;
    const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 7000, 1000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
    const physics = await PhysicsWorld.create(flat, null, player); owned.push(physics);
    const coordinator = new PhysicalAgentCoordinator(physics, r, { maxActors: 8, maxPromotionsPerTick: 2 }), manager = new WorldActorManager(coordinator, r, { terrainHeightAt: () => 0 });
    const campaign = createCampaign({ carId: player.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 3, mode: 'free-drive' }); campaign.traffic.density = 0;
    const context: PhysicalAgentContext = { playerProgressM: 1900, elapsedS: 0, environment: { grip: 1 },
      routeMetadata: { id: r.id, hash: 'fixture', lengthM: r.length, availableLengthM: r.length, complete: false, progressIsContinuous: true, roadSpeedMps: 25,
        trafficLanes: [{ id: 0, direction: 1, speedLimitMps: 25, widthM: 3.6 }, { id: 1, direction: -1, speedLimitMps: 25, widthM: 3.6 }] } };
    campaign.worldActors = createWorldActors(3);
    const ahead = civilian(r, 'traffic-90', 'sedan', 2200, 1, 28), behind = civilian(r, 'traffic-91', 'sedan', 1700, 1, 28); campaign.worldActors.ground.push(ahead, behind);
    for (let tick = 0; tick < 120 * 4; tick++) {
      campaign.elapsedS = context.elapsedS = tick * VEHICLE_FIXED_DT;
      manager.beforePhysics(campaign, context); coordinator.prepare([], context); physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish([], context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
    }
    // The left lane of the old road is the oncoming one here: the car ahead goes on in its own direction's lane.
    expect(ahead).toMatchObject({ status: 'cruising', lane: 0 }); expect(ahead.vehicle.speedMps).toBeGreaterThan(20);
    expect(behind.status).toBe('cruising'); expect(behind.vehicle.speedMps).toBeGreaterThan(15);
  });
});

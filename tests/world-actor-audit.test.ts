import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { WorldActorManager, createWorldActors, type WorldGroundActor } from '../src/ai/world-actors';
import { createHelicopter, HELICOPTER_LIMITS, stepHelicopter } from '../src/ai/helicopter';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { createVehicleState, getVehicleDefinition, stepVehicle, VEHICLE_FIXED_DT } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { buildRoadSurface } from '../src/world/road-surface';

const metrics: Record<string, unknown> = { scope: 'Independent synthetic slope and terrain-coverage boundary regressions. No real Canadian source or browser visual acceptance.' };
const owned: PhysicsWorld[] = [];
afterEach(() => owned.splice(0).forEach(world => world.dispose()));
afterAll(() => {
  if (process.env.TCR_WRITE_WORLD_ACTOR_AUDIT !== '1') return;
  metrics.createdAt = new Date().toISOString();
  metrics.sourceSha256 = Object.fromEntries(['src/vehicles/dynamics.ts', 'src/ai/world-actors.ts', 'src/ai/helicopter.ts', 'src/ai/physical-agents.ts', 'tests/world-actor-audit.test.ts']
    .map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]));
  writeFileSync('evidence/world-actor-independent-audit.json', JSON.stringify(metrics, null, 2) + '\n');
});
function gradeRoute() {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0;
  for (let z = 0; z <= 4000; z += 20) {
    const y = z < 1000 ? 0 : z < 2000 ? (z - 1000) * .12 : 120;
    const point = frame.toGlobal({ x: 0, y, z }); if (points.length) chainage += geodesicDistance(points.at(-1)!, point);
    points.push({ ...point, chainage, width: 8, sourceId: 'synthetic-independent-grade-audit' });
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-independent-grade-audit', title: 'Synthetic changing grade', fullRouteComplete: false,
    elevationStatus: 'Synthetic adversarial fixture', sourceIds: ['synthetic-independent-grade-audit'], origin, points });
}
describe('independent actor physics edge audit', () => {
  it('integrates along-road speed into a coherent three-dimensional displacement on a grade', () => {
    const state = createVehicleState('traffic-sedan'), grade = Math.atan(.2); state.speedMps = 20;
    stepVehicle(state, { throttle: 0, brake: 0, steer: 0 }, { gradeRad: grade }, VEHICLE_FIXED_DT);
    const expectedDistance = state.speedMps * VEHICLE_FIXED_DT;
    metrics.singleSlopeStep = { grade, expectedDistanceM: expectedDistance, actualDistanceM: Math.hypot(state.position.x, state.position.y, state.position.z), horizontalM: state.position.z, verticalM: state.position.y };
    expect(state.position.z).toBeCloseTo(expectedDistance * Math.cos(grade), 10);
    expect(state.position.y).toBeCloseTo(expectedDistance * Math.sin(grade), 10);
    expect(Math.hypot(state.position.x, state.position.y, state.position.z)).toBeCloseTo(expectedDistance, 10);
  });

  it.each([1, -1] as const)('keeps direction %i civilian pitch, clearance offset and roll through changing grades and actual physical promotion', async direction => {
    const route = gradeRoute(), spawn = route.sample(200), player = createVehicleState('atlas-v16', { x: spawn.x + 1.8, y: spawn.y + .12 + .42, z: spawn.z });
    const physics = await PhysicsWorld.create(buildRoadSurface(route), null, player); owned.push(physics);
    const coordinator = new PhysicalAgentCoordinator(physics, route), manager = new WorldActorManager(coordinator, route);
    const campaign = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 77 }); campaign.progressM = 200; campaign.validatedProgressM = 200; campaign.traffic.density = 0;
    for (const rival of campaign.rivals) rival.releaseS = 100000;
    campaign.worldActors = createWorldActors(77);
    const initialProgressM = direction > 0 ? 1500 : 2500, clearanceOffset = .018, rollOffset = .035;
    const sample = route.sample(initialProgressM), def = getVehicleDefinition('traffic-sedan'), vehicle = createVehicleState(def, { x: sample.x + direction * 1.8, y: sample.y + .12 + def.cogHeightM + clearanceOffset, z: sample.z });
    const pitch = -Math.atan(sample.grade * direction), yaw = direction > 0 ? 0 : Math.PI;
    const a = { x: Math.cos(yaw / 2) * Math.sin(pitch / 2), y: Math.sin(yaw / 2) * Math.cos(pitch / 2), z: -Math.sin(yaw / 2) * Math.sin(pitch / 2), w: Math.cos(yaw / 2) * Math.cos(pitch / 2) };
    const cr = Math.cos(rollOffset / 2), sr = Math.sin(rollOffset / 2);
    vehicle.rotation = { x: a.x * cr + a.y * sr, y: a.y * cr - a.x * sr, z: a.z * cr + a.w * sr, w: a.w * cr - a.z * sr };
    vehicle.heading = yaw; vehicle.speedMps = 22; vehicle.gear = 4;
    const actor: WorldGroundActor = { id: 'traffic-independent-grade', kind: 'civilian', model: 'sedan', vehicle, progressM: initialProgressM, lane: direction > 0 ? 0 : 1, laneOffsetM: direction * 1.8, direction,
      targetSpeedMps: 25, initialTargetSpeedMps: 25, active: true, headwayS: 1.8, maxAccelerationMps2: 3, transportFarPose: false, status: 'cruising', bornS: 0, emergencyLights: false, lightPhaseS: 0, damageRecorded: 0, lastImpactS: 0, history: [] };
    campaign.worldActors.ground.push(actor);
    const context: PhysicalAgentContext = { playerProgressM: 200, elapsedS: 0, routeMetadata: { id: route.id, hash: 'synthetic-grade-audit', lengthM: route.length,
      availableLengthM: route.length, complete: false, progressIsContinuous: true, roadSpeedMps: 25 }, environment: { grip: 1 } };
    let maxClearanceDriftM = 0;
    for (let i = 0; i < 120 * 40; i++) {
      context.elapsedS = campaign.elapsedS; manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
      physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
      stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM: 200, speedMps: 0, distanceDeltaM: 0, onRoad: true }, { ...context.routeMetadata,
        physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds }); coordinator.synchronizeFar(campaign.rivals);
      const ground = route.sample(actor.progressM).y + .12;
      maxClearanceDriftM = Math.max(maxClearanceDriftM, Math.abs(actor.vehicle.position.y - ground - def.cogHeightM - clearanceOffset));
    }
    expect(coordinator.states.has(actor.id)).toBe(false);
    const final = route.sample(actor.progressM), q = actor.vehicle.rotation!, forwardY = 2 * (q.y * q.z - q.w * q.x), expectedForwardY = Math.sin(Math.atan(final.grade * direction));
    const rightY = 2 * (q.x * q.y + q.w * q.z), expectedRightY = Math.cos(Math.atan(final.grade * direction)) * Math.sin(rollOffset);
    const outcome = { direction, progressM: actor.progressM, initialProgressM, finalRoadGrade: final.grade, retainedClearanceOffsetM: clearanceOffset,
      maxClearanceDriftM, bodyForwardY: forwardY, expectedForwardY, bodyRightY: rightY, expectedRightY, retainedRollOffsetRad: rollOffset,
      fuelUsedL: actor.vehicle.fuelUsedL, elapsedS: actor.vehicle.elapsedS, physicalPromotions: coordinator.counts.promotions };
    metrics[`farChangingGradeDirection${direction}`] = outcome;
    if (direction > 0) expect(actor.progressM).toBeGreaterThan(2050); else expect(actor.progressM).toBeLessThan(1950);
    expect(maxClearanceDriftM, 'Far actors will fall or penetrate the road when promoted').toBeLessThan(.00001);
    expect(Math.abs(forwardY - expectedForwardY), 'Far actor retains a stale pitch after the road grade changes').toBeLessThan(.0001);
    expect(Math.abs(rightY - expectedRightY), 'Source grade transport erased the migrated roll offset').toBeLessThan(.0001);
    // Explicit test fixture player relocation brings the persistent civilian into
    // range, still outside the 700 m view radius (an actor out of sight never becomes a
    // body inside it); the civilian itself receives no position/rotation reset or snap.
    const playerSample = route.sample(actor.progressM - direction * 800), playerDef = getVehicleDefinition(player.definitionId);
    const nearPlayer = createVehicleState(playerDef, { x: playerSample.x + 1.8, y: playerSample.y + .12 + playerDef.cogHeightM, z: playerSample.z });
    nearPlayer.elapsedS = physics.state.elapsedS; physics.setVehicle(nearPlayer); campaign.progressM = playerSample.chainage; campaign.validatedProgressM = playerSample.chainage;
    context.playerProgressM = campaign.progressM; context.elapsedS = campaign.elapsedS;
    const beforePromotion = structuredClone(actor.vehicle);
    manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
    expect(coordinator.states.has(actor.id)).toBe(true); expect(actor.vehicle).toEqual(beforePromotion);
    physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
    expect(actor.vehicle.elapsedS).toBeCloseTo(beforePromotion.elapsedS + VEHICLE_FIXED_DT, 8);
    expect(actor.vehicle.damage).toEqual(beforePromotion.damage); expect(Object.values(actor.vehicle.wheels).filter(wheel => wheel.grounded)).toHaveLength(4);
    expect(Math.hypot(actor.vehicle.position.x - beforePromotion.position.x, actor.vehicle.position.y - beforePromotion.position.y, actor.vehicle.position.z - beforePromotion.position.z)).toBeLessThan(.3);
    metrics[`promotionDirection${direction}`] = { exactStateBeforeTick: true, groundedWheelsAfterTick: 4, damageUnchanged: true, elapsedDeltaS: actor.vehicle.elapsedS - beforePromotion.elapsedS,
      positionDeltaM: Math.hypot(actor.vehicle.position.x - beforePromotion.position.x, actor.vehicle.position.y - beforePromotion.position.y, actor.vehicle.position.z - beforePromotion.position.z) };
    manager.reset(); coordinator.clear(campaign.rivals);
  }, 30000);

  it('brakes before an unavailable terrain boundary after accelerating to normal flight speed', () => {
    const aircraft = createHelicopter('helicopter-independent-boundary', { x: 0, y: 70, z: 0 }), boundary = 1000;
    const environment = { playerPosition: { x: 0, y: 0, z: 4000 }, playerVelocity: { x: 0, y: 0, z: 0 }, requested: true,
      terrainHeightAt: (_x: number, z: number) => z < boundary ? 0 : undefined, lineOfSight: () => false };
    let maximumZ = 0, maximumSpeed = 0, maximumAcceleration = 0;
    for (let i = 0; i < 120 * 70; i++) {
      const oldVelocity = { ...aircraft.velocity }; stepHelicopter(aircraft, VEHICLE_FIXED_DT, environment);
      maximumZ = Math.max(maximumZ, aircraft.position.z); maximumSpeed = Math.max(maximumSpeed, Math.hypot(aircraft.velocity.x, aircraft.velocity.z));
      maximumAcceleration = Math.max(maximumAcceleration, Math.hypot(aircraft.velocity.x - oldVelocity.x, aircraft.velocity.z - oldVelocity.z) / VEHICLE_FIXED_DT);
    }
    metrics.aircraftCoverageBoundary = { boundaryM: boundary, maximumZ, maximumSpeedMps: maximumSpeed, maximumAccelerationMps2: maximumAcceleration, finalVelocity: aircraft.velocity, phase: aircraft.phase };
    expect(maximumSpeed).toBeGreaterThan(50); expect(maximumSpeed).toBeLessThanOrEqual(HELICOPTER_LIMITS.speedMps + .001);
    expect(maximumAcceleration).toBeLessThanOrEqual(HELICOPTER_LIMITS.accelerationMps2 + .001);
    expect(maximumZ, 'Aircraft crossed beyond available source terrain while braking').toBeLessThan(boundary);
  });
});

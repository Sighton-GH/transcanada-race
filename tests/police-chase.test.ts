import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator, routeFollowingControl } from '../src/ai/physical-agents';
import type { PhysicalAgentContext, RouteFollowerObstacle } from '../src/ai/physical-agents';
import { LaneClosures } from '../src/ai/lane-closures';
import { WorldActorManager, createWorldActors, type WorldGroundActor } from '../src/ai/world-actors';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { createPursuit, stepPursuit } from '../src/ai/pursuit';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT, VEHICLES } from '../src/vehicles';
import { chaseSpeedMps } from '../src/ai/police-driving';
import { crossSection } from '../src/world/carriageway';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';
import type { RouteCoordinate } from '../src/world/route';

// G11: closed synthetic straight only. It checks that a fictional pursuit unit physically drives
// to the player, keeps up and can end the run; the real Hope route is covered by the opt-in
// tests/live-actors.test.ts.
const LENGTH = 24000, WIDTH = 9.2;
const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, LENGTH + 1000, 1000, 0, LENGTH + 1000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const owned: PhysicsWorld[] = []; afterEach(() => { owned.splice(0).forEach(world => world.dispose()); });

function straight(): WorldRoute {
  const origin = { lat: 49.1, lon: -122.3, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = []; let chainage = 0;
  for (let z = 0; z <= LENGTH; z += 25) { const geo = frame.toGlobal({ x: 0, y: 0, z }); if (points.length) chainage += geodesicDistance(points.at(-1)!, geo); points.push({ ...geo, chainage, width: WIDTH, sourceId: 'synthetic-chase-fixture' }); }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-chase-fixture', title: 'Closed pursuit fixture', fullRouteComplete: false, elevationStatus: 'synthetic flat', sourceIds: ['fixture'], origin, points });
}

async function setup(startM: number, heat: number) {
  const route = straight(), c = crossSection(WIDTH), s = route.sample(startM), lane = c.laneCentresM[0]!;
  const vehicle = createVehicleState('atlas-v16', { x: s.x + lane, y: s.y + .51, z: s.z }); vehicle.heading = 0;
  const campaign = createCampaign({ carId: vehicle.definitionId, vehicleIds: VEHICLES.map(car => car.id), seed: 91, mode: 'campaign' });
  campaign.progressM = startM; campaign.validatedProgressM = startM; campaign.traffic.density = 0;
  for (const rival of campaign.rivals) rival.releaseS = 1e9;
  campaign.worldActors = createWorldActors(91); campaign.worldActors.nextDispatchS = 0;
  campaign.pursuit.heat = heat; campaign.pursuit.requestedGroundUnits = Math.max(1, Math.floor(heat / 20));
  const physics = await PhysicsWorld.create(flat, null, vehicle); owned.push(physics);
  const coordinator = new PhysicalAgentCoordinator(physics, route);
  const manager = new WorldActorManager(coordinator, route, { terrainHeightAt: () => 0 });
  const context: PhysicalAgentContext = { playerProgressM: startM, elapsedS: 0, routeMetadata: { id: route.id, hash: 'fixture', lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES }, environment: { grip: 1 } };
  return { route, campaign, physics, coordinator, manager, context, c };
}
type Fixture = Awaited<ReturnType<typeof setup>>;

/** The test player: a route-following driver aiming for a lane offset and speed, braking for cars ahead in its lane. */
function tick(f: Fixture, laneOffsetM: number, targetSpeedMps: number) {
  const { campaign, context, manager, coordinator, physics, route } = f;
  context.playerProgressM = campaign.progressM; context.elapsedS = campaign.elapsedS;
  manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
  const obstacles: RouteFollowerObstacle[] = (campaign.worldActors?.ground ?? []).map(a => { const d = getVehicleDefinition(a.vehicle.definitionId); return { id: a.id, progressM: a.progressM, laneOffsetM: a.laneOffsetM, direction: a.direction, speedMps: Math.max(0, a.vehicle.speedMps), lengthM: d.lengthM, widthM: d.widthM }; });
  const { input } = routeFollowingControl(physics.state, route, { progressM: campaign.progressM, laneOffsetM, targetSpeedMps, endM: route.length, grip: 1, obstacles, laneLimitsM: [f.c.leftEdgeM + 1.2, f.c.pavedRightM - 1.2] });
  physics.step(input);
  coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
  const p = route.project(physics.state.position.x, physics.state.position.z, campaign.progressM, 100);
  stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM: p.chainage, speedMps: physics.state.speedMps, distanceDeltaM: 0, onRoad: true, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop }, { ...context.routeMetadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
  coordinator.synchronizeFar(campaign.rivals);
}
const police = (f: Fixture) => (f.campaign.worldActors?.ground ?? []).filter(a => a.kind === 'police');
const gapBehind = (f: Fixture) => Math.min(...police(f).map(a => f.campaign.progressM - a.progressM).filter(g => g > 0), Infinity);

describe('G11 fictional police pursue the player along the road', () => {
  it('driving on with a responding unit on the bumper builds the response instead of letting it cool', () => {
    const fleeing = createPursuit('balanced'), stopped = createPursuit('balanced');
    fleeing.heat = stopped.heat = 30;
    for (let i = 0; i < 120 * 30; i++) {
      stepPursuit(fleeing, 1 / 120, i / 120, { progressM: 0, speedMps: 30, distanceDeltaM: 0, failingToStop: true }, true);
      stepPursuit(stopped, 1 / 120, i / 120, { progressM: 0, speedMps: 0, distanceDeltaM: 0 }, true);
    }
    expect(fleeing.heat).toBeGreaterThan(60); expect(fleeing.stage).toBe('escalated');
    expect(stopped.heat).toBeLessThan(30);
  });

  it('a player breaking enough laws, with no pursuit to begin with, gets a responding unit on their tail', async () => {
    // Heat 0 and no offences: only the wanted level starts this chase. 153 km/h on a 100 km/h road is
    // speeding (over 150) but under the 155 at which a patrol seeing the player raises the heat itself.
    const f = await setup(2000, 0), fast = 153 / 3.6;
    f.campaign.pursuit.requestedGroundUnits = 0;
    let respondingAtS: number | null = null, closeS = 0;
    for (let i = 0; i < 120 * 160 && f.campaign.status !== 'restart-required'; i++) {
      tick(f, f.c.laneCentresM.at(-1)!, fast);
      const responding = police(f).filter(a => a.status === 'responding');
      if (respondingAtS === null && responding.length) respondingAtS = f.campaign.elapsedS;
      if (gapBehind(f) < 150) closeS += VEHICLE_FIXED_DT;
    }
    // Three speeding offences: 3 s grace, then one every 45 s.
    expect(f.campaign.pursuit.wanted!.total).toBeGreaterThanOrEqual(3);
    expect(respondingAtS).not.toBeNull(); expect(respondingAtS!).toBeGreaterThan(90); expect(respondingAtS!).toBeLessThan(110);
    expect(closeS).toBeGreaterThan(0); expect(f.physics.impactCount).toBe(0);
  }, 180_000);

  it('a unit dispatched a kilometre behind catches a player holding 140 km/h, follows in lane and then stops them', async () => {
    const f = await setup(2000, 0), cruise = 140 / 3.6;
    let caughtUpS: number | null = null;
    // Already at speed when the call goes out: units are sent to where the player was seen, and how fast.
    f.campaign.worldActors!.nextDispatchS = 1e9; f.campaign.pursuit.requestedGroundUnits = 0;
    while (f.physics.state.speedMps < cruise * .97) tick(f, f.c.laneCentresM[0]!, cruise);
    Object.assign(f.campaign.worldActors!, { called: true, nextDispatchS: f.campaign.elapsedS }); f.campaign.pursuit.heat = 40; f.campaign.pursuit.requestedGroundUnits = 1;
    const calledS = f.campaign.elapsedS;
    for (let i = 0; i < 120 * 90 && f.campaign.status !== 'restart-required'; i++) {
      tick(f, f.c.laneCentresM[0]!, cruise);
      if (caughtUpS === null && gapBehind(f) < 90) caughtUpS = f.campaign.elapsedS;
    }
    const unit = police(f)[0]!;
    expect(unit).toBeDefined();
    expect(unit.status).toBe('responding'); expect(unit.emergencyLights).toBe(true);
    // Dispatched out of sight behind, it closes on a player already well over the limit.
    expect(caughtUpS).not.toBeNull(); expect(caughtUpS! - calledS).toBeLessThan(80);
    expect(gapBehind(f)).toBeLessThan(90); expect(Math.abs(unit.vehicle.speedMps - f.physics.state.speedMps)).toBeLessThan(4);
    expect(f.physics.impactCount).toBe(0);
    // The player pulls onto the shoulder and stops; the unit stops behind and the run ends.
    for (let i = 0; i < 120 * 40 && f.campaign.status !== 'restart-required'; i++) tick(f, f.c.pavedRightM - 1.3, 0);
    expect(f.campaign.pursuit.stage).toBe('caught'); expect(f.campaign.status).toBe('restart-required');
    expect(gapBehind(f)).toBeLessThan(15); expect(f.physics.impactCount).toBe(0);
  }, 120_000);

  it('a faster player is met by a unit dispatched ahead, which slows in front of them until they are boxed in and stopped', async () => {
    // Heat high enough for two units: one closes from behind, the next is sent ahead.
    const f = await setup(2000, 62), cruise = 150 / 3.6;
    let ahead = 0;
    for (let i = 0; i < 120 * 150 && f.campaign.status !== 'restart-required'; i++) {
      tick(f, f.c.laneCentresM[0]!, cruise);
      ahead = Math.max(ahead, police(f).filter(a => a.progressM > f.campaign.progressM && a.status === 'responding').length);
    }
    expect(ahead).toBeGreaterThan(0);
    expect(f.campaign.pursuit.stage).toBe('caught'); expect(f.campaign.status).toBe('restart-required');
    expect(f.physics.impactCount).toBe(0);
  }, 180_000);

  it('a unit in front drives on past roadworks instead of stopping in the one open lane', async () => {
    // As above, but once the unit is there the road is roadworks from end to end.
    const f = await setup(2000, 62), cruise = 150 / 3.6, closures = new LaneClosures(f.route); let works = false, slowest = Infinity, there = 0; closures.covers = () => works; f.context.routeMetadata.laneClosures = closures;
    for (let i = 0; i < 120 * 150 && f.campaign.status !== 'restart-required'; i++) {
      tick(f, f.c.laneCentresM[0]!, cruise);
      const unit = police(f).find(a => a.status === 'responding' && a.progressM > f.campaign.progressM && a.progressM < f.campaign.progressM + 100 && f.coordinator.states.has(a.id)); if (!unit) continue;
      works = true; there++; slowest = Math.min(slowest, unit.vehicle.speedMps);
    }
    expect(there).toBeGreaterThan(120); expect(slowest).toBeGreaterThan(17); expect(f.campaign.status).not.toBe('restart-required');
  }, 180_000);

  it('hands a physical actor that leaves the installed collision back to the far integrator', async () => {
    const f = await setup(2000, 0), s = f.route.sample(2400), lane = f.c.laneCentresM[0]!;
    const vehicle = createVehicleState('police-sedan', { x: s.x + lane, y: s.y + .7, z: s.z }); vehicle.heading = 0; vehicle.rotation = { x: 0, y: 0, z: 0, w: 1 };
    const unit: WorldGroundActor = { id: 'police-77', kind: 'police', model: 'police-sedan', vehicle, progressM: 2400, direction: 1, lane: 0, laneOffsetM: lane, targetSpeedMps: 0, initialTargetSpeedMps: 0, active: true, headwayS: 1.25, maxAccelerationMps2: 2.5, transportFarPose: false, status: 'patrolling', bornS: 0, emergencyLights: false, lightPhaseS: 0, damageRecorded: 0, lastImpactS: 0, history: [] };
    f.campaign.worldActors!.nextDispatchS = 1e9; f.campaign.worldActors!.ground.push(unit);
    let covered = true; f.context.hasPromotionCoverage = () => covered;
    for (let i = 0; i < 240; i++) tick(f, lane, 0);
    expect(f.coordinator.states.has(unit.id)).toBe(true);
    covered = false;
    for (let i = 0; i < 240; i++) tick(f, lane, 0);
    expect(f.coordinator.states.has(unit.id)).toBe(false);
    expect(f.campaign.worldActors!.ground.some(a => a.id === unit.id)).toBe(true);
  });

  it('a unit waiting ahead lets the player come up to it and stops when they do', () => {
    const ahead = (quarryMps: number, gapM = -240) => chaseSpeedMps({ gapM, quarryMps, speedMps: 25, topMps: 68, patrolMps: 25, inSight: true, role: 'hold', rank: 0, bumpersM: 4.8 });
    for (const quarry of [10, 20, 25, 40]) expect(ahead(quarry), `${quarry} m/s`).toBeLessThan(quarry);
    expect(ahead(0)).toBe(0); expect(ahead(40)).toBeGreaterThan(25);
  });
  it('reaches a player who slowed to 90 km/h behind the units sent out ahead, and one who stopped there', async () => {
    for (const slow of [25, 0]) {
      const f = await setup(2000, 0), cruise = 140 / 3.6;
      Object.assign(f.campaign.worldActors!, { nextDispatchS: 1e9 });
      while (f.physics.state.speedMps < cruise * .97) tick(f, f.c.laneCentresM[0]!, cruise);
      // Last seen a while ago: this unit comes in from further along the road.
      Object.assign(f.campaign.worldActors!, { called: true, nextDispatchS: f.campaign.elapsedS + 3 }); f.campaign.pursuit.heat = 45; f.campaign.pursuit.requestedGroundUnits = 1;
      let met = false, reached = false;
      for (let i = 0; i < 120 * 170 && !reached && f.campaign.status !== 'restart-required'; i++) {
        const nearest = Math.min(...police(f).map(a => Math.abs(a.progressM - f.campaign.progressM)), Infinity);
        met ||= nearest < 280; reached = nearest < 60;
        tick(f, f.c.laneCentresM[0]!, met ? slow : cruise);
      }
      expect(met, `${slow} m/s`).toBe(true); expect(reached || f.campaign.pursuit.stage === 'caught', `${slow} m/s`).toBe(true);
    }
  }, 180_000);
});

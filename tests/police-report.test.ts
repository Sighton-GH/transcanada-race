/**
 * Opt-in measured police report on a closed synthetic curving freeway with civilian traffic.
 * It drives the shipping managers and physics only and works on any revision that has them, so
 * the same scenarios give before and after numbers (docs/POLICE.md).
 *   TCR_POLICE_REPORT=out.json npx vitest run tests/police-report.test.ts
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import type { PlayerTelemetry } from '../src/race/types';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, VEHICLES } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

const out = process.env.TCR_POLICE_REPORT, LENGTH = 30000, WIDTH = 9.2;
const flat = { positions: new Float32Array([-40000, 0, -40000, 40000, 0, -40000, -40000, 0, 40000, 40000, 0, 40000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
/** Straights and constant-rate bends down to a 500 m radius. */
function curving(): WorldRoute {
  const origin = { lat: 49.1, lon: -122.3, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, z = 0, heading = 0;
  for (let s = 0; s <= LENGTH; s += 10) {
    const geo = frame.toGlobal({ x, y: 0, z }); if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: WIDTH, sourceId: 'synthetic-police-report' });
    heading += 10 / 500 * Math.max(-1, Math.min(1, 1.6 * Math.sin(s / 420) * (Math.sin(s / 1900) > -.2 ? 1 : 0)));
    x += Math.sin(heading) * 10; z += Math.cos(heading) * 10;
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-police-report', title: 'Closed police report fixture', fullRouteComplete: false, elevationStatus: 'synthetic flat', sourceIds: ['fixture'], origin, points });
}
interface Scenario { name: string; heat: number; seconds: number; density: number; plan(t: number): { kmh: number; lane: 'slow' | 'fast' | 'shoulder' } }
const SCENARIOS: Scenario[] = [
  { name: 'clean record, then 160 km/h in traffic', heat: 0, seconds: 200, density: .45, plan: () => ({ kmh: 160, lane: 'fast' }) },
  { name: 'chase at 150 km/h in traffic, then pulls over', heat: 45, seconds: 200, density: .45, plan: t => t < 130 ? { kmh: 150, lane: 'fast' } : { kmh: 0, lane: 'shoulder' } },
  { name: 'three units at 150 km/h, then an emergency stop in lane', heat: 62, seconds: 160, density: 0, plan: t => t < 110 ? { kmh: 150, lane: 'slow' } : { kmh: 0, lane: 'slow' } },
  { name: 'faster than any unit (300 km/h)', heat: 45, seconds: 150, density: .45, plan: () => ({ kmh: 300, lane: 'fast' }) },
];
async function simulate(scenario: Scenario, seed: number) {
  const route = curving(), c = crossSection(WIDTH), startM = 2000, s = route.sample(startM), lane = c.laneCentresM[0]!;
  const vehicle = createVehicleState('atlas-v16', { x: s.x + Math.cos(s.heading) * lane, y: s.y + .51, z: s.z - Math.sin(s.heading) * lane }); vehicle.heading = s.heading;
  const campaign = createCampaign({ carId: vehicle.definitionId, vehicleIds: VEHICLES.map(car => car.id), seed, mode: 'campaign', initialWeather: 'clear' });
  campaign.progressM = campaign.validatedProgressM = startM; campaign.traffic.density = scenario.density;
  for (const rival of campaign.rivals) rival.releaseS = 1e9;
  campaign.worldActors = createWorldActors(seed); campaign.pursuit.heat = scenario.heat;
  if (scenario.heat && campaign.pursuit.wanted) { campaign.pursuit.wanted.offences = campaign.pursuit.wanted.total = scenario.heat > 60 ? 7 : 5; }
  const physics = await PhysicsWorld.create(flat, null, vehicle);
  const coordinator = new PhysicalAgentCoordinator(physics, route), manager = new WorldActorManager(coordinator, route, { terrainHeightAt: () => 0 });
  const context: PhysicalAgentContext = { playerProgressM: startM, elapsedS: 0, routeMetadata: { id: route.id, hash: 'fixture', lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES }, environment: { grip: 1 } };
  const r = { requestedAtS: null as number | null, firstLightsAtS: null as number | null, within100mAtS: null as number | null, closestM: Infinity, tailGapMeanM: 0, unitsMax: 0, playerImpacts: 0, policeHits: 0, peakAccelMps2: 0,
    largestLaneJumpM: 0, heldUpByTrafficS: 0, overlapS: 0, stoppedAtS: null as number | null, caughtAtS: null as number | null, chaseEndedAtS: null as number | null, stepMeanMs: 0, stepP95Ms: 0 };
  const lanes = new Map<string, number>(), damage = new Map<string, number>(), ms: number[] = []; let tail = 0, tailN = 0, last = vehicle.distanceM, impacts = 0, everRequested = false;
  for (let i = 0; i < 120 * scenario.seconds && campaign.status !== 'restart-required'; i++) {
    const t = campaign.elapsedS, plan = scenario.plan(t), offset = plan.lane === 'slow' ? c.laneCentresM[0]! : plan.lane === 'fast' ? c.laneCentresM[1]! : c.pavedRightM - 1.3;
    context.playerProgressM = campaign.progressM; context.elapsedS = t;
    const start = performance.now();
    manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
    let spent = performance.now() - start;
    const obstacles: RouteFollowerObstacle[] = coordinator.obstacles.filter(o => o.id !== 'player');
    physics.step(routeFollowingControl(physics.state, route, { progressM: campaign.progressM, laneOffsetM: offset, targetSpeedMps: plan.kmh / 3.6, endM: route.length, grip: 1, obstacles, closingBrakeMps2: 6, cornerGripFraction: .7, cornerLimitG: .9, previewMaxM: 500, laneLimitsM: [c.leftEdgeM + 1.2, c.pavedRightM - 1.2] }).input);
    const again = performance.now();
    coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, dt); spent += performance.now() - again; ms.push(spent);
    const p = route.project(physics.state.position.x, physics.state.position.z, campaign.progressM, 150), hit = physics.impactCount !== impacts; impacts = physics.impactCount;
    const other = (hit ? (physics.lastImpact as { otherActorId?: string | null } | null)?.otherActorId : null) ?? null;
    if (other?.startsWith('police-')) r.playerImpacts++;
    const telemetry = { progressM: p.chainage, speedMps: physics.state.speedMps, distanceDeltaM: physics.state.distanceM - last, onRoad: true, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop, seenByPolice: manager.seenByPolice,
      witness: (manager as unknown as { witness?: string }).witness, collisionSeverity: hit ? Math.min(1, (physics.lastImpact?.deltaVMps ?? 0) / 25) : 0, collisionWith: hit ? other?.startsWith('police-') ? 'police' : other ? 'vehicle' : 'object' : undefined } as PlayerTelemetry;
    last = physics.state.distanceM;
    stepCampaign(campaign, dt, telemetry, { ...context.routeMetadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds }); coordinator.synchronizeFar(campaign.rivals);
    if (campaign.pursuit.requestedGroundUnits > 0) { r.requestedAtS ??= t; everRequested = true; } else if (everRequested) r.chaseEndedAtS ??= t;
    const ground = campaign.worldActors!.ground, units = ground.filter(a => a.kind === 'police' && a.status === 'responding');
    r.unitsMax = Math.max(r.unitsMax, units.length);
    if (units.length) r.firstLightsAtS ??= t;
    let nearest = Infinity;
    for (const u of units) {
      const gap = campaign.progressM - u.progressM, near = Math.abs(gap) < 700;
      if (Math.abs(gap) < 100) r.within100mAtS ??= t;
      r.closestM = Math.min(r.closestM, Math.hypot(u.vehicle.position.x - physics.state.position.x, u.vehicle.position.z - physics.state.position.z));
      if (gap > 0) nearest = Math.min(nearest, gap);
      if (near) r.peakAccelMps2 = Math.max(r.peakAccelMps2, u.vehicle.accelerationMps2);
      r.largestLaneJumpM = Math.max(r.largestLaneJumpM, Math.abs(u.laneOffsetM - (lanes.get(u.id) ?? u.laneOffsetM))); lanes.set(u.id, u.laneOffsetM);
      if (ground.some(o => o.kind === 'civilian' && o.direction === u.direction && o.progressM > u.progressM && o.progressM - u.progressM < 45 && (gap < 0 || o.progressM < campaign.progressM) && Math.abs(coordinator.obstacles.find(x => x.id === o.id)!.laneOffsetM - (coordinator.obstacles.find(x => x.id === u.id)?.laneOffsetM ?? 99)) < 2 && u.vehicle.speedMps < physics.state.speedMps * .8)) r.heldUpByTrafficS += dt;
      if (units.some(o => o.id > u.id && Math.abs(o.progressM - u.progressM) < 9 && Math.abs(o.laneOffsetM - u.laneOffsetM) < 2.4 && o.vehicle.speedMps > 3)) r.overlapS += dt;
    }
    for (const a of ground) if (a.kind === 'police') { const d = a.vehicle.damage.structure; if (d > (damage.get(a.id) ?? 0) + .002) r.policeHits++; damage.set(a.id, Math.max(d, damage.get(a.id) ?? 0)); }
    if (nearest < 200) { tail += nearest; tailN++; }
    if (plan.kmh === 0 && Math.abs(physics.state.speedMps) < 1) r.stoppedAtS ??= t;
    if (campaign.pursuit.stage === 'caught') r.caughtAtS = t;
  }
  manager.reset(); coordinator.clear(campaign.rivals); physics.dispose();
  ms.sort((a, b) => a - b); r.tailGapMeanM = tailN ? tail / tailN : NaN; r.stepMeanMs = ms.reduce((a, b) => a + b, 0) / ms.length; r.stepP95Ms = ms[Math.floor(ms.length * .95)]!;
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Number.isFinite(v) ? +v.toFixed(3) : null : v]));
}
it.skipIf(!out)('measures police response, closing, collisions and chase end', async () => {
  const report = [];
  for (const scenario of SCENARIOS) for (const seed of [91, 17, 2026]) report.push({ scenario: scenario.name, seed, ...await simulate(scenario, seed) });
  writeFileSync(out!, JSON.stringify(report, null, 1) + '\n'); expect(report).toHaveLength(12);
}, 1_200_000);

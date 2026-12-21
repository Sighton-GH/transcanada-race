/**
 * Opt-in: installed tile residency with the full live field on the streamed Hope route.
 *
 * Runs the game's handoff coverage rules (TransCanadaGame.handoffCanStep: pin every body, keep
 * the safe envelope, prefetch 4 s ahead with the Hope neighbourhood) with 15 physical rivals and
 * the world actors from Horseshoe Bay, twice: with the optional prefetch limited to what the
 * player can reach (limitPrefetchToPlayer, as the game) and without it (the rule before 21
 * December). Reports the peak number of installed tiles, ticks spent with more than two, and
 * prefetch requests. Prefetches are awaited here, so a slow tile cannot stall the run; the
 * browser verifier remains the evidence for stalls and frame timing.
 *
 *   TCR_HOPE_RESIDENCY=assets/geodata/hope-drive/world [TCR_HOPE_RESIDENCY_KM=12] \
 *   npx vitest run tests/hope-residency.test.ts --silent=false
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { PhysicsWorld } from '../src/app/physics-world';
import { driveCoverage, hopePreviewPrefetch, keepsHandoffCoverage, limitPrefetchToPlayer, stoppingCollisionSpan, sweptCollisionSpan } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCampaign, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';

const folder = process.env.TCR_HOPE_RESIDENCY;
const km = Number(process.env.TCR_HOPE_RESIDENCY_KM ?? 12);
const PLAYER = 'atlas-v16';

function gradeLimits(route: WorldRoute) {
  const limits = new Float32Array(Math.ceil(route.length) + 1).fill(60);
  let last = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!, grade = (b.y - a.y) / (b.chainage - a.chainage), change = Math.abs(grade - last); last = grade;
    if (change < .035) continue;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 10); m++) limits[m] = Math.min(limits[m]!, change > .1 ? 7 : 14);
  }
  return limits;
}

it.skipIf(!folder)('optional prefetch keeps two installed tiles with the live field', { timeout: 4 * 3600_000 }, async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const limits = gradeLimits(route), stations = stationsForRoute(route.id);
  const metadata: RouteMetadata = { id: route.id, hash: manifest.route.sha256, lengthM: route.length, availableLengthM: route.length, complete: false,
    progressIsContinuous: true, region: 'Coastal British Columbia', roadSpeedMps: 27.8, servicePointsM: stations.map(s => s.chainageM), trafficLanes: DIVIDED_FREEWAY_LANES };

  async function run(limited: boolean) {
    const model = getVehicleDefinition(PLAYER), s = route.sample(0), lane = crossSection(s.width).laneCentresM[0]!;
    const vehicle = createVehicleState(model, { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + model.cogHeightM + .05, z: s.z - Math.sin(s.heading) * lane });
    vehicle.heading = s.heading;
    const physics = await PhysicsWorld.create(null, null, vehicle);
    const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, { useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; } },
      new AbortController().signal, () => {}, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal }, fetcher);
    const o = physics.origin;
    physics.rebase({ x: Math.round((vehicle.position.x - o.x) / 256) * 256, y: 0, z: Math.round((vehicle.position.z - o.z) / 256) * 256 });
    const seed = 0x7c2026;
    const campaign: CampaignState = createCampaign({ carId: model.id, vehicleIds: VEHICLES.map(v => v.id), seed, mode: 'campaign', initialWeather: 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18) });
    campaign.worldActors = createWorldActors(seed);
    const coordinator = new PhysicalAgentCoordinator(physics, route);
    const manager = new WorldActorManager(coordinator, route, { terrainHeightAt: (x, z) => terrain.sampleHeight(x, z) });
    const project = (state: Readonly<VehicleState>, near: number) => route.project(state.position.x, state.position.z, near, 100);
    let lastDistance = 0, station = 0, requests = 0, overTwo = 0, peak = 0, unsafe = 0, maxPhysical = 0;
    const firstOver: unknown[] = [];
    try {
      for (let tick = 0; station < km * 1000; tick++) {
        if (tick > 120 * 60 * 30) throw new Error('Run did not reach the target');
        const grip = weatherGrip(campaign.weather), p = route.project(vehicle.position.x, vehicle.position.z, station, 350);
        // As TransCanadaGame.handoffBodies and pinHandoffBodies.
        const bodies = [{ state: vehicle as Readonly<VehicleState>, projection: p }, ...[...coordinator.states].map(([id, state]) => ({ state, projection: project(state, coordinator.getPhysicalProgress(id)) }))
          .filter(b => limited ? keepsHandoffCoverage({ state: vehicle, projection: p }, b, () => pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))
            : Math.hypot(b.state.position.x - vehicle.position.x, b.state.position.z - vehicle.position.z) <= 250 || pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))];
        pilot.setOccupiedCollisionSpans(bodies.map(b => { const stop = stoppingCollisionSpan(route, b.state, b.projection, grip, 1); return pilot.hasInstalledCollision(stop) ? stop : sweptCollisionSpan(route, b.state, b.projection); }));
        const fits = (d: Parameters<typeof pilot.fitsOccupied>[0]) => pilot.fitsOccupied(d);
        const safe = driveCoverage(route, bodies, grip, 0, fits);
        if (!pilot.readiness(safe).ready) {
          // The game stops the clock and loads the stopping envelope here: count it as a stall.
          unsafe++;
          await pilot.prepareCoverage({ ...safe, velocityMps: 0, actorSpans: [] }, safe);
        }
        const ahead4 = driveCoverage(route, bodies, grip, 4, fits);
        const demand = hopePreviewPrefetch(route, limited ? limitPrefetchToPlayer(route, ahead4, bodies, grip, span => pilot.hasInstalledCollision(span)) : ahead4);
        if (pilot.fitsOccupied(demand)) {
          const ahead = pilot.readiness(demand), safeIds = pilot.readiness(safe).requiredTileIds;
          if (safeIds.every(id => ahead.requiredTileIds.includes(id)) && !ahead.ready) { requests++; await pilot.prepareCoverage(demand, safe); }
        }
        const installed = pilot.diagnostics(p.chainage).ids;
        peak = Math.max(peak, installed.length);
        if (installed.length > 2) { overTwo++; if (firstOver.length < 3) firstOver.push({ m: Math.round(p.chainage), installed, bodies: bodies.map(b => Math.round(b.projection.chainage)) }); }
        const context: PhysicalAgentContext = { playerProgressM: campaign.progressM, elapsedS: campaign.elapsedS, routeMetadata: metadata, environment: { grip },
          hasPromotionCoverage: (state, progressM) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), grip, 1)) };
        manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
        // As TransCanadaGame.step: pin the handoff bodies again after promotion and demotion.
        const kept = [{ state: vehicle as Readonly<VehicleState>, projection: p }, ...[...coordinator.states].map(([id, state]) => ({ state, projection: project(state, coordinator.getPhysicalProgress(id)) }))
          .filter(b => limited ? keepsHandoffCoverage({ state: vehicle, projection: p }, b, () => pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))
            : Math.hypot(b.state.position.x - vehicle.position.x, b.state.position.z - vehicle.position.z) <= 250 || pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))];
        pilot.setOccupiedCollisionSpans(kept.map(b => { const stop = stoppingCollisionSpan(route, b.state, b.projection, grip, 1); return pilot.hasInstalledCollision(stop) ? stop : sweptCollisionSpan(route, b.state, b.projection); }));
        maxPhysical = Math.max(maxPhysical, coordinator.physicalRivalIds.size);
        const c = crossSection(route.sample(p.chainage).width);
        const obstacles: RouteFollowerObstacle[] = [...coordinator.states].map(([id, state]) => {
          const d = getVehicleDefinition(state.definitionId), pr = project(state, coordinator.getPhysicalProgress(id));
          return { id, progressM: pr.chainage, laneOffsetM: pr.lateral, direction: Math.cos(state.heading - pr.sample.heading) < 0 ? -1 : 1, speedMps: Math.max(0, state.speedMps), lengthM: d.lengthM, widthM: d.widthM };
        });
        const input = routeFollowingControl(vehicle, route, { progressM: p.chainage, laneOffsetM: c.laneCentresM[0]!, targetSpeedMps: Math.min(Number(process.env.TCR_HOPE_RESIDENCY_MPS ?? 22), limits[Math.floor(p.chainage)]!), endM: route.length, grip: 1, obstacles: process.env.TCR_HOPE_RESIDENCY_OBSTACLES ? obstacles : [], headwayS: 1.2, laneLimitsM: [c.leftEdgeM + 1.1, c.pavedRightM - 1.1] }).input;
        if (process.env.TCR_DEBUG && tick % 120 === 0) process.stderr.write(JSON.stringify({ tick, m: Math.round(p.chainage), lat: +p.lateral.toFixed(2), v: +vehicle.speedMps.toFixed(1), steer: input.steer, thr: input.throttle, brk: input.brake, obstacles: obstacles.filter(o => Math.abs(o.progressM - p.chainage) < 60).length }) + '\n');
        physics.step(input, { grip, gradeRad: Math.atan(p.sample.grade) });
        coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, dt);
        const q = route.project(vehicle.position.x, vehicle.position.z, station, 350);
        station = q.chainage;
        const ox = vehicle.position.x - physics.origin.x, oz = vehicle.position.z - physics.origin.z;
        if (Math.hypot(ox, oz) > 2048) physics.rebase({ x: Math.round(ox / 256) * 256, y: 0, z: Math.round(oz / 256) * 256 });
        stepCampaign(campaign, dt, { progressM: q.chainage, speedMps: vehicle.speedMps, distanceDeltaM: vehicle.distanceM - lastDistance, damage: vehicle.damage.structure,
          energyFraction: vehicle.fuelL / model.fuelCapacityL, onRoad: true, serviceActive: false, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop },
        { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
        lastDistance = vehicle.distanceM;
        coordinator.synchronizeFar(campaign.rivals);
        if (vehicle.destroyed || q.distance > q.sample.width / 2 + 14) throw new Error(`Test driver lost the road at ${q.chainage.toFixed(0)} m: ${JSON.stringify({ d: q.distance, lat: q.lateral, w: q.sample.width, v: vehicle.speedMps, y: vehicle.position.y - q.sample.y, tick, impacts: physics.impactCount })}`);
      }
      return { limited, km, elapsedS: +campaign.elapsedS.toFixed(1), peakInstalled: peak, pilotPeak: pilot.diagnostics(station).peakInstalledTiles, peakCoverage: pilot.diagnostics(station).peakCoverage, ticksOverTwo: overTwo, stallsWouldBe: unsafe, prefetchRequests: requests, maxPhysicalRivals: maxPhysical, firstOver };
    } finally { manager.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); physics.dispose(); }
  }
  const before = await run(false), after = await run(true);
  process.stderr.write(JSON.stringify({ before, after }) + '\n');
  expect(after.stallsWouldBe).toBeLessThanOrEqual(before.stallsWouldBe);
  expect(after.pilotPeak).toBeLessThanOrEqual(2);
});

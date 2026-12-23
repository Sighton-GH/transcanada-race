/**
 * Opt-in pace measurement of watch mode's driver on the joined race route (G06, G08, G09), with the streamed road,
 * shoulders, barriers and tunnels the game collides with, stepped as TransCanadaGame.step does. Optionally with the
 * game's rivals, civilian traffic and police. Nothing here is a pass/fail gate: it reports speeds, impacts and resets.
 *
 *   TCR_AUTOPILOT_LIVE=out.json TCR_LIVE_SPAN=40000:70000 TCR_CARS=atlas-v16 TCR_TRAFFIC=1 \
 *   npx vitest run tests/autopilot-live.test.ts
 *
 * TCR_TRAFFIC=1 adds civilian traffic and police, 2 the 15 rivals as well (from the grid when the span starts at 0).
 * TCR_FUEL=1 uses the real tank and the refuelling truck; otherwise the tank is kept full. TCR_WEATHER names the first weather; TCR_HELP=0 leaves out the autopilot's extra grip; TCR_HANDBACK=same or slow
 * hands the car to a player every 20 s. TCR_GRIP holds the road's grip (1 dry, .65 soaked, .3 snow).
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { DRIVE } from '../src/ai/flat-out';
import { ROAD_USE } from '../src/ai/flat-out-line';
import { STEERING } from '../src/ai/flat-out-steering';
import { Autopilot } from '../src/ai/autopilot';
import { PhysicalAgentCoordinator, plausibleProgressStep, routeFollowingControl, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { isDividedLaneGraph } from '../src/ai/traffic';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { PhysicsWorld } from '../src/app/physics-world';
import { raceMetadata } from '../src/app/race-route';
import { advanceSupportTruck } from '../src/app/support-truck';
import { driveCoverage, keepsHandoffCoverage, limitPrefetchToPlayer, stoppingCollisionSpan, streamingDemand, sweptCollisionSpan } from '../src/app/swept-collision-span';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { createCampaign, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import { AUTODRIVE_HELP, createVehicleState, nextAutodriveHelp, getVehicleDefinition, requestService, restoreCondition, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleState } from '../src/vehicles';
import { ROADSIDE_M } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { localVerticalAt } from '../src/world/race-vertical';
import { loadRaceWorld, type RaceWorld } from '../src/world/race-world';
import { buildRoadChainageSampler } from '../src/world/road-chainage';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { tunnelSpanAt, tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorldFetch } from './support/race-world-fetch';

// TCR_SET='{"DRIVE":{...},"ROAD_USE":{...}}' tries other driver settings.
const set = JSON.parse(process.env.TCR_SET ?? '{}'); Object.assign(DRIVE, set.DRIVE); Object.assign(ROAD_USE, set.ROAD_USE); Object.assign(STEERING, set.STEERING); Object.assign(AUTODRIVE_HELP, set.HELP);

const out = process.env.TCR_AUTOPILOT_LIVE, trafficLevel = Number(process.env.TCR_TRAFFIC ?? 0);

function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { waterLevelLocal: section.world.terrain.waterLevelLocal, ground: (x: number, z: number) => section.world.terrain.sampleHeight(x, z) } }));
}

type ChainageAt = ReturnType<typeof buildRoadChainageSampler>;
async function drive(race: RaceWorld, roadChainageAt: ChainageAt, id: string, fromM: number, toM: number) {
  const { route, manifest } = race, def = getVehicleDefinition(id), start = route.sample(fromM), offset = Math.min(2.2, start.width * .23);
  const vehicle = createVehicleState(def, { x: start.x + Math.cos(start.heading) * offset, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM + .05, z: start.z - Math.sin(start.heading) * offset });
  vehicle.heading = start.heading; vehicle.limiterEnabled = false; vehicle.assists.steering = false; // As TransCanadaGame.syncAssists while watching.
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, { useStreamedSurfaces() {}, installStreamedSurface: () => () => {} },
    new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  const campaign: CampaignState = createCampaign({ carId: id, vehicleIds: VEHICLES.map(v => v.id), seed: Number(process.env.TCR_SEED ?? 0x51e2026), mode: trafficLevel ? 'campaign' : 'free-drive', initialWeather: (process.env.TCR_WEATHER ?? 'clear') as 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18) });
  campaign.progressM = campaign.validatedProgressM = fromM;
  if (trafficLevel) campaign.worldActors = createWorldActors(campaign.seed);
  if (trafficLevel < 2 || fromM > 200) for (const rival of campaign.rivals) rival.releaseS = 1e9;
  const base: RouteMetadata = { id: route.id, hash: manifest.route.sha256, lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: [] };
  const stations = stationsForRoute(route.id), tunnels = tunnelSpans(route), coordinator = new PhysicalAgentCoordinator(physics, route);
  const manager = trafficLevel ? new WorldActorManager(coordinator, route, { terrainHeightAt: () => undefined as unknown as number }) : null, autopilot = new Autopilot();
  const project = (state: Readonly<VehicleState>, near: number) => route.project(state.position.x, state.position.z, near, 100);
  const rebase = () => { const o = physics.origin, x = vehicle.position.x - o.x, z = vehicle.position.z - o.z; physics.rebase({ x: Math.round(x / 256) * 256, y: 0, z: Math.round(z / 256) * 256 }); };
  const place = async (atM: number, state: VehicleState) => {
    // As TransCanadaGame.recoverToRoad: on the road, level, almost stopped.
    const s = route.sample(atM); let lane = Math.min(2.2, s.width * .23);
    for (const l of [lane, -lane, 0]) if ([...coordinator.states.values()].every(v => Math.hypot(v.position.x - s.x - Math.cos(s.heading) * l, v.position.z - s.z + Math.sin(s.heading) * l) > 9)) { lane = l; break; }
    state.position = { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: s.z - Math.sin(s.heading) * lane };
    state.heading = s.heading; state.rotation = { x: 0, y: Math.sin(s.heading / 2), z: 0, w: Math.cos(s.heading / 2) };
    state.speedMps = 0; state.lateralSpeedMps = 0; state.verticalSpeedMps = 0; state.yawRate = 0; state.angularVelocity = { x: 0, y: 0, z: 0 };
    physics.setVehicle(state); campaign.progressM = atM; autopilot.reset();
  };
  /** Room under the floor's four corners (front left, front right, rear left, rear right), for the trace. */
  const floorRoom = () => {
    const r = vehicle.rotation!, up = localVerticalAt(route.frame, vehicle.position).up;
    return ([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([sx, sz]) => {
      const v = { x: sx * def.widthM * .455, y: def.heightM * .2 - def.cogHeightM, z: sz * def.lengthM * .46 }, tx = 2 * (r.y * v.z - r.z * v.y), ty = 2 * (r.z * v.x - r.x * v.z), tz = 2 * (r.x * v.y - r.y * v.x);
      const c = { x: vehicle.position.x + v.x + r.w * tx + r.y * tz - r.z * ty, y: vehicle.position.y + v.y + r.w * ty + r.z * tx - r.x * tz, z: vehicle.position.z + v.z + r.w * tz + r.x * ty - r.y * tx };
      const at = route.project(c.x, c.z, campaign.progressM, 60), slope = -(up.x * Math.cos(at.sample.heading) - up.z * Math.sin(at.sample.heading)) / up.y;
      return +(c.y - at.sample.y - ROAD_SURFACE_RISE_M - slope * at.lateral).toFixed(3);
    });
  };
  pilot.resetCoverage();
  await pilot.prepareCoverage(streamingDemand(vehicle, project(vehicle, fromM), 1, 4));
  physics.setVehicle(vehicle); rebase();
  const bins = new Array<number>(12).fill(0), slow: string[] = [], hits: string[] = [], trace: number[][] = [], slowest = new Map<number, [number, number]>();
  let required = '', lastDistance = 0, ticks = 0, recovers = 0, totalled = 0, impacts = 0, impactsSeen = 0, carHits = 0, slides = 0, sliding = false, atOver300 = 0, stepMs = 0, offRoadS = 0, over200 = 0, driverMs = 0, driverWorstMs = 0, waits = 0, loadStops = 0, loads = 0, airS = 0, offLineM = 0, progressStops = 0;
  const player = new Autopilot(), handBackMps: number[] = []; let help = process.env.TCR_HANDBACK ? 0 : 1, wasWatching = true, handBacks = 0, playerLaneM = 0, reached = false; const below = { start: 0, traffic: 0, road: 0, regaining: 0 };
  const gaps = new Map<string, number>(); let passed = 0, closestM = Infinity;
  const maxTicks = Number(process.env.TCR_MAX_S ?? 3600) / dt;
  while (campaign.progressM < toM && ticks < maxTicks) {
    if (process.env.TCR_PROGRESS && ticks % 1200 === 0) appendFileSync(process.env.TCR_PROGRESS, `${(ticks * dt).toFixed(0)} s, km ${(campaign.progressM / 1000).toFixed(2)}, ${(vehicle.speedMps * 3.6).toFixed(0)} km/h, ${coordinator.states.size} cars, ${loads} loads, real ${(performance.now() / 1000).toFixed(0)} s\n`);
    // As TransCanadaGame.syncRouteMetadata: traffic on lanes the new section does not have leaves.
    { const lanes = raceMetadata(base, campaign.progressM).trafficLanes!; if (campaign.traffic.agents.length) campaign.traffic.agents = campaign.traffic.agents.filter(agent => lanes.some(lane => lane.id === agent.lane && lane.direction === agent.direction)); }
    const metadata = raceMetadata(base, campaign.progressM), grip = (process.env.TCR_GRIP ? Number(process.env.TCR_GRIP) : weatherGrip(campaign.weather)), p = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
    if (ticks % 120 === 0) physics.setGravityUp(localVerticalAt(route.frame, vehicle.position).up);
    const all = [{ state: vehicle as Readonly<VehicleState>, projection: p }, ...[...coordinator.states].map(([key, state]) => ({ state: state as Readonly<VehicleState>, projection: project(state, coordinator.getPhysicalProgress(key)) }))];
    const bodies = all.filter((b, i) => i === 0 || keepsHandoffCoverage(all[0]!, b, () => pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1))));
    const spans = () => bodies.map(b => { const stop = stoppingCollisionSpan(route, b.state, b.projection, grip, 1); return pilot.hasInstalledCollision(stop) ? stop : sweptCollisionSpan(route, b.state, b.projection); }).filter(span => pilot.hasInstalledCollision(span));
    pilot.setOccupiedCollisionSpans(spans());
    const safe = driveCoverage(route, bodies, grip, 0, d => pilot.fitsOccupied(d));
    if (!pilot.readiness(safe).ready) { waits++; try { await pilot.prepareCoverage(safe, { ...safe, velocityMps: 0, actorSpans: [] }); } catch (error) {
      // An airborne car's stopping span can exceed the installed-road budget; the game pauses there. Count it and go on with the road beside the car.
      if (!/budget/.test(String(error))) throw error;
      loadStops++; hits.push(`LOAD STOP ${p.chainage.toFixed(0)} m`);
      await pilot.prepareCoverage({ ...safe, velocityMps: 0, actorSpans: bodies.map(b => { const f = sweptCollisionSpan(route, b.state, b.projection); return { startChainage: f.startChainage, endChainage: Math.min(route.length, f.endChainage + 300) }; }) }, { ...safe, velocityMps: 0, actorSpans: [] });
    } required = ''; }
    const ahead = limitPrefetchToPlayer(route, driveCoverage(route, bodies, grip, 4, d => pilot.fitsOccupied(d)), bodies, grip, span => pilot.hasInstalledCollision(span));
    if (pilot.fitsOccupied(ahead)) {
      const readiness = pilot.readiness(ahead), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready && key !== required) { loads++; try { await pilot.prepareCoverage(ahead, safe); } catch (error) { if (!/budget/.test(String(error))) throw error; } required = key; }
    }
    const context: PhysicalAgentContext = { playerProgressM: campaign.progressM, elapsedS: campaign.elapsedS, routeMetadata: metadata, environment: { grip },
      hasPromotionCoverage: (state, progressM) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), grip, 1)) };
    const service = ['requested', 'approaching', 'connecting', 'transferring'].includes(vehicle.service.phase);
    const truck = advanceSupportTruck(vehicle, route, p.chainage, p.lateral, coordinator.obstacles, dt);
    manager?.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context); pilot.setOccupiedCollisionSpans(spans());
    if (!process.env.TCR_FUEL) { vehicle.fuelL = def.fuelCapacityL; vehicle.batteryKwh = def.batteryCapacityKwh; }
    const began = performance.now();
    // TCR_HANDBACK: every 20 s someone takes the wheel for 7 s: the same driver in the player's own car, or one who only slows down in the lane.
    const handBack = process.env.TCR_HANDBACK, watching = !handBack || ticks * dt % 27 < 20;
    if (watching !== wasWatching) { if (!watching) { handBacks++; handBackMps.push(Math.round(vehicle.speedMps * 3.6)); playerLaneM = Math.max(-p.sample.width / 2 + 1.2, Math.min(p.sample.width / 2 - 1.2, p.lateral)); } (watching ? autopilot : player).reset(); vehicle.assists.steering = !watching && handBack === 'slow'; wasWatching = watching; }
    help = process.env.TCR_HELP === '0' ? 0 : handBack ? nextAutodriveHelp(help, watching, dt) : 1;
    let step = (watching ? autopilot : player).step(vehicle, route, { progressM: campaign.progressM, endM: route.length, elapsedS: campaign.elapsedS, grip, obstacles: coordinator.obstacles, autodriveHelp: help, divided: isDividedLaneGraph(metadata.trafficLanes), stations: process.env.TCR_FUEL ? stations : [], supportTruck: true }, dt);
    if (!watching && handBack === 'slow') step = { ...step, input: routeFollowingControl(vehicle, route, { progressM: campaign.progressM, laneOffsetM: playerLaneM, targetSpeedMps: 100 / 3.6, endM: route.length, grip }).input };
    const took = performance.now() - began; driverMs += took; if (ticks > 1200) driverWorstMs = Math.max(driverWorstMs, took);
    if (step.serviceRequest) requestService(vehicle, step.serviceRequest);
    const t0 = performance.now();
    physics.step(step.input, { autodriveHelp: help, grip: grip * (p.distance > p.sample.width / 2 + ROADSIDE_M ? .8 : 1), gradeRad: Math.atan(p.sample.grade), ambientTemperatureC: campaign.weather.temperatureC, windForwardMps: campaign.weather.windMps * .3, service: service ? truck : undefined }, dt, p.distance <= p.sample.width / 2 + ROADSIDE_M && !!tunnelSpanAt(tunnels, p.chainage));
    stepMs += performance.now() - t0; ticks++;
    coordinator.finish(campaign.rivals, context); manager?.afterPhysics(campaign, context, dt);
    const q = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350), kmh = vehicle.speedMps * 3.6;
    if (Math.hypot(vehicle.position.x - physics.origin.x, vehicle.position.z - physics.origin.z) > 2048) rebase();
    bins[Math.min(11, Math.max(0, Math.floor(kmh / 40)))]!++; if (kmh >= 300) { atOver300++; reached = true; } else below[!reached ? 'start' : step.targetSpeedMps * 3.6 >= 300 ? 'regaining' : step.passing ? 'traffic' : 'road'] += dt; if (kmh >= 200) over200++;
    if (q.distance > q.sample.width / 2 + ROADSIDE_M) offRoadS += dt;
    for (const o of coordinator.obstacles) { if (o.id === 'player') continue; const gap = o.progressM - q.chainage; if (gap < 0 && gaps.get(o.id)! > 0) passed++; gaps.set(o.id, gap); if (Math.abs(gap) < (o.lengthM + def.lengthM) / 2) closestM = Math.min(closestM, Math.abs(o.laneOffsetM - q.lateral) - (o.widthM + def.widthM) / 2); }
    if (Object.values(vehicle.wheels).filter(w => w.grounded).length < 2) airS += dt; offLineM = Math.max(offLineM, vehicle.speedMps > 20 ? Math.abs(q.lateral - step.laneOffsetM) : 0);
    const km = Math.floor(q.chainage / 1000), was = slowest.get(km); if (!was || kmh < was[0]) slowest.set(km, [kmh, q.chainage]);
    if (process.env.TCR_TRACE && ticks % Number(process.env.TCR_TRACE_TICKS ?? 12) === 0) trace.push([+q.chainage.toFixed(1), +kmh.toFixed(1), +(step.targetSpeedMps * 3.6).toFixed(1), +q.lateral.toFixed(2), +step.laneOffsetM.toFixed(2), +(vehicle.lateralAccelerationMps2 / 9.80665).toFixed(2), +vehicle.lateralSpeedMps.toFixed(2), +step.input.steer.toFixed(3), +step.input.throttle.toFixed(2), +step.input.brake.toFixed(2), step.input.nitro ? 1 : 0, +step.nearestGapM.toFixed(0), +vehicle.yawRate.toFixed(3), +Math.min(...Object.values(vehicle.wheels).map(w => w.normalLoadN / 1000)).toFixed(1), +Math.max(...Object.values(vehicle.wheels).map(w => w.compressionM)).toFixed(3), ...floorRoom()]);
    const slip = Math.abs(Math.atan2(vehicle.lateralSpeedMps, Math.max(8, vehicle.speedMps))) > .26; if (slip && !sliding && vehicle.speedMps > 12) { slides++; slow.push(`slide ${q.chainage.toFixed(0)} m ${kmh.toFixed(0)} km/h`); } sliding = slip;
    if (physics.impactCount !== impactsSeen) {
      impacts += Math.max(0, physics.impactCount - impactsSeen); impactsSeen = physics.impactCount; const hit = physics.lastImpact!; if (hit.otherActorId) carHits++;
      if (process.env.TCR_HIT) process.stderr.write(`HIT ${JSON.stringify(hit)} at ${JSON.stringify(vehicle.position)} origin ${JSON.stringify(physics.origin)} tiles ${pilot.diagnostics(q.chainage).ids.join()} ahead ${required}\n`);
      hits.push(`${q.chainage.toFixed(0)} m ${kmh.toFixed(0)} km/h lat ${q.lateral.toFixed(1)} dv ${hit.deltaVMps.toFixed(1)} ${hit.side} ${hit.otherActorId ?? 'road'}`);
    }
    let progressM = roadChainageAt(vehicle.position) ?? q.chainage;
    if (vehicle.destroyed || physics.belowStreamedFloor(vehicle.position.y)) {
      totalled++; hits.push(`TOTALLED ${q.chainage.toFixed(0)} m`);
      vehicle.destroyed = false; restoreCondition(vehicle); progressM = Math.min(toM, Math.max(campaign.progressM, q.chainage) + 80); await place(progressM, vehicle); campaign.progressM = progressM;
    } else if (step.recover || physics.playerRolledOver) { recovers++; hits.push(`RESET ${q.chainage.toFixed(0)} m`); progressM = Math.min(q.chainage, campaign.progressM); await place(progressM, vehicle); }
    if (trafficLevel) stepCampaign(campaign, dt, { progressM, progressStepM: plausibleProgressStep(route, campaign.progressM, q.lateral, vehicle.speedMps), speedMps: vehicle.speedMps, distanceDeltaM: Math.max(0, vehicle.distanceM - lastDistance), damage: 0, energyFraction: 1, onRoad: true, serviceActive: service, nearbyPursuers: 0, raceIncident: false, failingToStop: false },
      { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager!.managedTrafficIds });
    else { campaign.elapsedS += dt; if (Math.abs(progressM - campaign.progressM) <= plausibleProgressStep(route, campaign.progressM, q.lateral, vehicle.speedMps)) campaign.progressM = progressM; }
    // The campaign refuses a jump in progress, for good: the game would then never see the car move on.
    if (Math.abs(progressM - campaign.progressM) > 3) { progressStops++; hits.push(`PROGRESS STOPPED ${campaign.progressM.toFixed(0)} m at ${q.lateral.toFixed(1)}`); campaign.progressM = progressM; }
    if (campaign.status !== 'racing') { hits.push(`campaign ${campaign.status}: ${campaign.pursuit.stage}`); campaign.status = 'racing'; campaign.pursuit.stage = 'clear' as never; campaign.pursuit.heat = 0; }
    lastDistance = vehicle.distanceM; coordinator.synchronizeFar(campaign.rivals);
  }
  const timeS = ticks * dt, km = (campaign.progressM - fromM) / 1000;
  const report = { id, traffic: trafficLevel, fromKm: fromM / 1000, km: +km.toFixed(1), avgKmh: +(km / timeS * 3600).toFixed(1), over300Pct: +(atOver300 / ticks * 100).toFixed(1), over200Pct: +(over200 / ticks * 100).toFixed(1), peakKmh: Math.round(vehicle.peakSpeedMps * 3.6), impacts, carHits, totalled, recovers, slides, manoeuvres: autopilot.manoeuvreCount, offRoadS: +offRoadS.toFixed(1), damage: +vehicle.damage.structure.toFixed(3),
    bins40Kmh: bins.map(n => Math.round(n / ticks * 100)), physicsMs: +(stepMs / ticks).toFixed(3), driverMs: +(driverMs / ticks).toFixed(3), driverWorstMs: +driverWorstMs.toFixed(1), waits, below300S: Object.fromEntries(Object.entries(below).map(([k, v]) => [k, +v.toFixed(1)])), handBacks, handBackKmh: handBackMps, passed, closestM: Number.isFinite(closestM) ? +closestM.toFixed(2) : null, loadStops, progressStops, airS: +airS.toFixed(2), offLineM: +offLineM.toFixed(2), hits: hits.slice(0, 40), slow: slow.slice(0, 20), slowest: [...slowest.values()].map(([v, s]) => [Math.round(s), Math.round(v)]) };
  try { manager?.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); } finally { physics.dispose(); }
  if (process.env.TCR_TRACE) writeFileSync(`${process.env.TCR_TRACE}-${id}-${fromM}.json`, JSON.stringify(trace));
  return report;
}

it.skipIf(!out)('measures watch mode on the streamed race route', async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  try {
    const race = await loadRaceWorld(raceWorldFetch()), rows: unknown[] = [], strip = buildRoadGeometry(race.route);
    // As the game's renderer: the continuous road strip measures progress, so a bend's vertices make no jumps.
    const roadChainageAt = buildRoadChainageSampler({ positions: new Float32Array(strip.positions), indices: new Uint32Array(strip.indices) }, strip.samples.map(sample => sample.chainage));
    for (const span of (process.env.TCR_LIVE_SPAN ?? '100:30000').split(',')) for (const id of (process.env.TCR_CARS ?? 'atlas-v16').split(',')) {
      const [from, to] = span.split(':').map(Number) as [number, number], row = await drive(race, roadChainageAt, id, from, Math.min(to, race.route.length - 60));
      rows.push(row); writeFileSync(out!, JSON.stringify(rows, null, 1));
    }
  } finally { vi.unstubAllGlobals(); }
}, 3_600_000);

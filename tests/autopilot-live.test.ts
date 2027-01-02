/**
 * Opt-in pace measurement of watch mode's driver on the joined race route (G06, G08, G09), with the streamed road,
 * shoulders, barriers and tunnels the game collides with, stepped as TransCanadaGame.step does. Optionally with the
 * game's rivals, civilian traffic and police. Nothing here is a pass/fail gate: it reports speeds, impacts and resets.
 *
 *   TCR_AUTOPILOT_LIVE=out.json TCR_LIVE_SPAN=40000:70000 TCR_CARS=atlas-v16 TCR_TRAFFIC=1 \
 *   npx vitest run tests/autopilot-live.test.ts
 *
 * TCR_TRAFFIC=1 adds civilian traffic and police, 2 the 15 rivals as well (from the grid when the span starts at 0).
 * TCR_SCENES=1 adds the roadworks and crash scenes of the drive (TCR_SEED).
 * TCR_FUEL=1 uses the real tank and the refuelling truck; otherwise the tank is kept full. TCR_WEATHER names the first weather; TCR_HELP=0 leaves out the autopilot's extra grip; TCR_HANDBACK=same or slow
 * hands the car to a player every 20 s. TCR_GRIP holds the road's grip (1 dry, .65 soaked, .3 snow).
 * TCR_SPEED=100 is the speed the player set for the autopilot (AutopilotContext.maxMps).
 * TCR_LIMIT=250 holds the car to that many km/h with its own speed limiter, to stay among the rivals. TCR_POLICE=1 lets the
 * police see and stop it (TCR_STOP_S: it pulls up after so many seconds). TCR_RIVALS=1 starts the rivals round the car where the span starts past the grid.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { DRIVE } from '../src/ai/flat-out';
import { ROAD_USE } from '../src/ai/flat-out-line';
import { STEERING } from '../src/ai/flat-out-steering';
import { Autopilot } from '../src/ai/autopilot';
import { LaneClosures } from '../src/ai/lane-closures';
import { fieldVehicleIds } from '../src/ai/field-pace';
import { PhysicalAgentCoordinator, plausibleProgressStep, routeFollowingControl, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { rivalRoadShape } from '../src/ai/rival-road';
import { isDividedLaneGraph, trySpawnTraffic } from '../src/ai/traffic';
import { openRoad } from '../src/race/campaign';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { RoadSceneSolids } from '../src/app/road-scene-solids';
import { PhysicsWorld } from '../src/app/physics-world';
import { raceMetadata } from '../src/app/race-route';
import { advanceSupportTruck } from '../src/app/support-truck';
import { driveCoverage, hopePreviewPrefetch, viewPrefetch, keepsHandoffCoverage, limitPrefetchToPlayer, stoppingCollisionSpan, streamingDemand, sweptCollisionSpan } from '../src/app/swept-collision-span';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { createCampaign, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import { AUTODRIVE_HELP, cancelService, createVehicleState, nextAutodriveHelp, getVehicleDefinition, requestService, restoreCondition, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { energyLeft } from '../src/ai/autopilot-pit';
import { carriagewayLayout, ROADSIDE_M, twoWayLaneCentres } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { localVerticalAt } from '../src/world/race-vertical';
import { loadRaceWorldWithTerrains, type RaceWorld } from '../src/world/race-world';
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
    grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));
}

type ChainageAt = ReturnType<typeof buildRoadChainageSampler>;
async function drive(race: RaceWorld, roadChainageAt: ChainageAt, id: string, fromM: number, toM: number) {
  const { route, manifest } = race, def = getVehicleDefinition(id), start = route.sample(fromM), offset = process.env.TCR_PARK ? Number(process.env.TCR_PARK) : Math.min(2.2, start.width * .23);
  const vehicle = createVehicleState(def, { x: start.x + Math.cos(start.heading) * offset, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM + .05, z: start.z - Math.sin(start.heading) * offset });
  vehicle.heading = start.heading; vehicle.limiterEnabled = false; vehicle.assists.steering = false; // As TransCanadaGame.syncAssists while watching.
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, { useStreamedSurfaces() {}, installStreamedSurface: () => () => {} },
    new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  const campaign: CampaignState = createCampaign({ carId: id, vehicleIds: fieldVehicleIds(id), seed: Number(process.env.TCR_SEED ?? 0x51e2026), mode: trafficLevel ? 'campaign' : 'free-drive', initialWeather: (process.env.TCR_WEATHER ?? 'clear') as 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18) });
  campaign.progressM = campaign.validatedProgressM = fromM;
  if (trafficLevel) campaign.worldActors = createWorldActors(campaign.seed);
  const among = trafficLevel >= 2 && fromM > 200 && !!process.env.TCR_RIVALS;
  if (trafficLevel < 2 || fromM > 200 && !among) for (const rival of campaign.rivals) rival.releaseS = 1e9;
  if (among) campaign.rivals.forEach((rival, i) => {
    const atM = fromM + (i - 7) * 90 + (i > 6 ? 60 : -30), s = route.sample(atM), v = rival.vehicle, d = getVehicleDefinition(rival.carId), lane = Math.min(2.2, s.width * .23);
    v.position = { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + d.cogHeightM, z: s.z - Math.sin(s.heading) * lane }; v.heading = s.heading; v.rotation = { x: 0, y: Math.sin(s.heading / 2), z: 0, w: Math.cos(s.heading / 2) };
    rival.progressM = atM; rival.lane = 0; rival.releaseS = 0; rival.status = 'racing';
  });
  if (process.env.TCR_LIMIT) { vehicle.limiterEnabled = true; vehicle.limiterTargetMps = Number(process.env.TCR_LIMIT) / 3.6; }
  const base: RouteMetadata = { id: route.id, hash: manifest.route.sha256, lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: [], curvatureAt: rivalRoadShape(route) };
  // TCR_FIELD: that many rivals, one every 45 m ahead of the start, to meet a scene in company. With TCR_PARK (a lateral offset) the player's
  // car stands there with its brakes on and the rivals come from behind it.
  campaign.rivals.slice(0, Number(process.env.TCR_FIELD ?? 0)).forEach((rival, i) => { rival.releaseS = 0; rival.progressM = process.env.TCR_PARK ? fromM - 900 - 45 * i : fromM + 45 * (i + 1); rival.lane = i % 2; });
  if (process.env.TCR_SCENES) { campaign.roadScenes = { version: 1, seed: campaign.seed, fromM: 0 }; base.laneClosures = new LaneClosures(route).follow(campaign.roadScenes); }
  const solids = process.env.TCR_SCENES ? new RoadSceneSolids(physics, route) : null;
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
  const rivalRows = new Map(campaign.rivals.map(rival => [rival.id, { fromM: 0, startS: -1, nearS: 0, nearM: 0, farS: 0, farM: 0, topMps: 0, lastM: rival.progressM, hits: 0, damage: 0, offS: 0 }]));
  let aiMs = 0, seenCars = 0, seenSamples = 0, cars = 0, bodiesMax = 0, orderChanges = 0, order = ''; let lowestEnergy = 1; const police = { firstOffenceS: null as number | null, calledS: null as number | null, lightsS: null as number | null, within150S: 0, chasedS: 0, unitsMax: 0, unitsSeen: new Set<string>(), hits: 0, caughtS: null as number | null, escapes: 0, topMps: 0, aheadS: 0, airS: 0, airSeesS: 0, bikes: 0, slowestMps: 999, log: [] as string[] };
  const rivalLog = new Map<string, string[]>(), rivalNear = new Set<string>(), rivalTrack = new Map<string, string[]>(), rivalOut = new Set<string>(); let policeImpacts = 0, wantedSerial = 0;
  let slowLaneM = offset;
  // At the scenes: seconds each road user stood in the shut part, how many got past, the longest standstill and whoever was damaged there.
  const scenes = base.laneClosures, inside = new Map<string, number>(), got = { ours: new Set<string>(), theirs: new Set<string>() }, still = new Map<string, number>(), longest = { id: '', s: 0, km: 0, lateralM: 0 }, sceneDamage = new Map<string, number>();
  const maxTicks = Number(process.env.TCR_MAX_S ?? 3600) / dt;
  if (manager) {
    const metadata = raceMetadata(base, campaign.progressM), opening = { playerProgressM: campaign.progressM, elapsedS: 0, routeMetadata: metadata, hasPromotionCoverage: (state: Readonly<VehicleState>, progressM: number) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), 1, 1)) };
    openRoad(campaign, metadata); manager.openRoad(campaign, opening); coordinator.promoteTraffic(opening);
  }
  // TCR_DENSE: a busy road from the start, ordinary cars in every lane out to 2.4 km both ways (one every so many metres), and as many more as fit.
  if (process.env.TCR_DENSE) {
    campaign.traffic.density = 1; const lanes = raceMetadata(base, fromM).trafficLanes!, every = Number(process.env.TCR_DENSE);
    for (let d = 760; d < 2400; d += every) for (const lane of lanes) for (const sign of [-1, 1]) trySpawnTraffic(campaign.traffic, lane, fromM + sign * d, { playerProgressM: fromM, routeLengthM: route.length, availableLengthM: route.length, lanes });
  }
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
    // As the game: with the road that is in view, at the shortest render distance. Without it traffic ahead waits, unseen, for road to stand on.
    const ahead = viewPrefetch(route, hopePreviewPrefetch(route, limitPrefetchToPlayer(route, driveCoverage(route, bodies, grip, 4, d => pilot.fitsOccupied(d)), bodies, grip, span => pilot.hasInstalledCollision(span))), 2000, d => pilot.fitsOccupied(d));
    if (pilot.fitsOccupied(ahead)) {
      const readiness = pilot.readiness(ahead), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready && key !== required) { loads++; try { await pilot.prepareCoverage(ahead, safe); } catch (error) { if (!/budget/.test(String(error))) throw error; } required = key; }
    }
    const context: PhysicalAgentContext = { playerProgressM: campaign.progressM, elapsedS: campaign.elapsedS, routeMetadata: metadata, environment: { grip },
      hasPromotionCoverage: (state, progressM) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), grip, 1)) };
    const service = ['requested', 'approaching', 'connecting', 'transferring'].includes(vehicle.service.phase);
    const truck = advanceSupportTruck(vehicle, route, p.chainage, p.lateral, coordinator.obstacles, dt);
    const t1 = performance.now(); manager?.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context); aiMs += performance.now() - t1; pilot.setOccupiedCollisionSpans(spans());
    if (process.env.TCR_START_FUEL && ticks === 0) { vehicle.fuelL = def.fuelCapacityL * Number(process.env.TCR_START_FUEL); vehicle.batteryKwh = def.batteryCapacityKwh * (def.propulsion === 'electric' ? Number(process.env.TCR_START_FUEL) : 1); }
    if (!process.env.TCR_FUEL) { vehicle.fuelL = def.fuelCapacityL; vehicle.batteryKwh = def.batteryCapacityKwh; }
    const began = performance.now();
    // TCR_HANDBACK: every 20 s someone takes the wheel for 7 s: the same driver in the player's own car, or one who only slows down in the lane.
    const handBack = process.env.TCR_HANDBACK, watching = !handBack || ticks * dt % 27 < 20;
    if (watching !== wasWatching) { if (!watching) { handBacks++; handBackMps.push(Math.round(vehicle.speedMps * 3.6)); playerLaneM = Math.max(-p.sample.width / 2 + 1.2, Math.min(p.sample.width / 2 - 1.2, p.lateral)); } (watching ? autopilot : player).reset(); vehicle.assists.steering = !watching && handBack === 'slow'; wasWatching = watching; }
    help = process.env.TCR_HELP === '0' ? 0 : handBack ? nextAutodriveHelp(help, watching, dt) : 1;
    let step = (watching ? autopilot : player).step(vehicle, route, { progressM: campaign.progressM, endM: route.length, elapsedS: campaign.elapsedS, grip, obstacles: coordinator.obstacles, autodriveHelp: help, divided: isDividedLaneGraph(metadata.trafficLanes), laneClosures: base.laneClosures, stations: process.env.TCR_FUEL ? stations : [], supportTruck: true, ...(process.env.TCR_SPEED ? { maxMps: Number(process.env.TCR_SPEED) / 3.6 } : {}), ...(process.env.TCR_POLICE && manager ? { police: manager.policeView(campaign) } : {}) }, dt);
    if (step.cancelService) cancelService(vehicle, 'broke off'); if (step.notice) police.log.push(`   ${campaign.elapsedS.toFixed(0)}s ${step.notice}`); lowestEnergy = Math.min(lowestEnergy, energyLeft(vehicle).fraction);
    if (process.env.TCR_PARK) step = { ...step, recover: false, input: { throttle: 0, brake: 1, steer: 0, performanceMode: false } };
    if (process.env.TCR_SLOW) {
      // An unhurried player at TCR_SLOW km/h in the slow lane, who does what the signs say.
      const two = route.twoWayAt(campaign.progressM), own = two ? twoWayLaneCentres(p.sample.width).ours[0]! : carriagewayLayout(p.sample.width).laneCentresM[0]!, c = base.laneClosures;
      const goal = c?.sharedLaneM(campaign.progressM, slowLaneM, true) ?? (c?.sharedLaneM(campaign.progressM) !== undefined ? own : c?.openLaneM(campaign.progressM, own, 260)) ?? own; slowLaneM += Math.max(-1.5 * dt, Math.min(1.5 * dt, goal - slowLaneM));
      step = { ...step, recover: false, input: routeFollowingControl(vehicle, route, { progressM: campaign.progressM, laneOffsetM: slowLaneM, targetSpeedMps: Math.min(Number(process.env.TCR_SLOW) / 3.6, c?.limitMps(campaign.progressM, 1, 'civilian') ?? Infinity), stopM: c?.stopM(campaign.progressM, 1, vehicle.speedMps, slowLaneM, true), endM: route.length, grip, obstacles: coordinator.obstacles.filter(o => o.id !== 'player') }).input };
    }
    if (!watching && handBack === 'slow') step = { ...step, input: routeFollowingControl(vehicle, route, { progressM: campaign.progressM, laneOffsetM: playerLaneM, targetSpeedMps: 100 / 3.6, endM: route.length, grip }).input };
    const took = performance.now() - began; driverMs += took; if (ticks > 1200) driverWorstMs = Math.max(driverWorstMs, took);
    if (process.env.TCR_STOP_S && ticks * dt > Number(process.env.TCR_STOP_S)) step = { ...step, input: { throttle: 0, brake: .7, steer: step.input.steer } };
    if (step.serviceRequest) requestService(vehicle, step.serviceRequest);
    const t0 = performance.now();
    solids?.update(campaign.roadScenes, campaign.progressM);
    physics.step(step.input, { autodriveHelp: help, grip: grip * (p.distance > p.sample.width / 2 + ROADSIDE_M ? .8 : 1), gradeRad: Math.atan(p.sample.grade), ambientTemperatureC: campaign.weather.temperatureC, windForwardMps: campaign.weather.windMps * .3, service: service ? truck : undefined }, dt, p.distance <= p.sample.width / 2 + ROADSIDE_M && !!tunnelSpanAt(tunnels, p.chainage));
    stepMs += performance.now() - t0; ticks++;
    const t2 = performance.now(); coordinator.finish(campaign.rivals, context); manager?.afterPhysics(campaign, context, dt); aiMs += performance.now() - t2;
    const q = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350), kmh = vehicle.speedMps * 3.6;
    if (Math.hypot(vehicle.position.x - physics.origin.x, vehicle.position.z - physics.origin.z) > 2048) rebase();
    bins[Math.min(11, Math.max(0, Math.floor(kmh / 40)))]!++; if (kmh >= 300) { atOver300++; reached = true; } else below[!reached ? 'start' : step.targetSpeedMps * 3.6 >= 300 ? 'regaining' : step.passing ? 'traffic' : 'road'] += dt; if (kmh >= 200) over200++;
    if (q.distance > q.sample.width / 2 + ROADSIDE_M) offRoadS += dt;
    for (const o of coordinator.obstacles) { if (o.id === 'player') continue; const gap = o.progressM - q.chainage; if (gap < 0 && gaps.get(o.id)! > 0) passed++; gaps.set(o.id, gap); if (Math.abs(gap) < (o.lengthM + def.lengthM) / 2) closestM = Math.min(closestM, Math.abs(o.laneOffsetM - q.lateral) - (o.widthM + def.widthM) / 2); }
    if (process.env.TCR_WATCH && ticks % Number(process.env.TCR_WATCH_TICKS ?? 1200) === 0) appendFileSync(process.env.TCR_WATCH, `${(ticks * dt).toFixed(0)} s ${scenes?.scenes.filter(s => Math.abs(s.closedFromM - campaign.progressM) < 1500).map(s => `${s.taperFromM.toFixed(0)}-${s.endM.toFixed(0)} ${JSON.stringify(scenes.signals(s))}`).join()}\n${coordinator.obstacles.filter(o => o.standOffM === undefined && Math.abs(o.progressM - campaign.progressM) < 1200).sort((a, b) => a.progressM - b.progressM).map(o => `   ${o.id}${coordinator.states.has(o.id) ? '' : ' (far)'} ${o.direction > 0 ? '>' : '<'} ${o.progressM.toFixed(0)} lat ${o.laneOffsetM.toFixed(1)} ${(o.speedMps * 3.6).toFixed(0)} km/h`).join('\n')}\n`);
    if (ticks % 12 === 0) for (const o of coordinator.obstacles) {
      if (o.standOffM !== undefined || o.id === 'player' && process.env.TCR_PARK) continue;
      if ((o.id === 'player' || coordinator.states.has(o.id)) && scenes?.occupies(o.progressM, o.laneOffsetM, o.widthM - .4, o.lengthM)) inside.set(o.id, (inside.get(o.id) ?? 0) + .1);
      if (scenes && !scenes.covers(o.progressM, 900)) { still.delete(o.id); continue; }
      if (scenes?.scenes.some(s => o.direction > 0 ? o.progressM > s.endM && o.progressM < s.endM + 60 : o.progressM < s.taperFromM && o.progressM > s.taperFromM - 60)) got[o.direction > 0 ? 'ours' : 'theirs'].add(o.id);
      const s = Math.abs(o.speedMps) < .5 && Math.abs(o.laneOffsetM) < 12 && !(sceneDamage.get(o.id)! > 0) ? (still.get(o.id) ?? 0) + .1 : 0; still.set(o.id, s); if (s > longest.s) Object.assign(longest, { id: o.id, s: +s.toFixed(1), km: +(o.progressM / 1000).toFixed(3), lateralM: +o.laneOffsetM.toFixed(1) });
      const d = coordinator.states.get(o.id)?.damage.structure ?? 0; if (d > .01 && d > (sceneDamage.get(o.id) ?? 0) + .02) { sceneDamage.set(o.id, +d.toFixed(2)); hits.push(`${campaign.elapsedS.toFixed(0)} s ${o.id} damaged ${d.toFixed(2)} at ${o.progressM.toFixed(0)} lat ${o.laneOffsetM.toFixed(1)} ${(o.speedMps * 3.6).toFixed(0)} km/h; near: ${coordinator.obstacles.filter(x => x !== o && Math.abs(x.progressM - o.progressM) < 12 && x.standOffM === undefined).map(x => `${x.id} ${(x.progressM - o.progressM).toFixed(1)} lat ${x.laneOffsetM.toFixed(1)} ${(x.speedMps * 3.6).toFixed(0)}`).join(', ')}`); }
    }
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
    const t3 = performance.now(), watched = !!process.env.TCR_POLICE && !!manager, hitNow = physics.impactCount !== policeImpacts; policeImpacts = physics.impactCount;
    if (trafficLevel) stepCampaign(campaign, dt, { progressM, progressStepM: plausibleProgressStep(route, campaign.progressM, q.lateral, vehicle.speedMps), speedMps: vehicle.speedMps, distanceDeltaM: Math.max(0, vehicle.distanceM - lastDistance), damage: 0, energyFraction: 1, onRoad: true, serviceActive: service, ...(watched ? { nearbyPursuers: manager!.nearbyPursuers, raceIncident: manager!.observedRaceIncident, failingToStop: manager!.failingToStop, seenByPolice: manager!.seenByPolice, witness: manager!.witness, ...(hitNow ? { collisionSeverity: Math.min(1, (physics.lastImpact?.deltaVMps ?? 0) / 25), collisionWith: !physics.lastImpact?.otherActorId ? 'object' as const : physics.lastImpact.otherActorId.startsWith('police-') ? 'police' as const : 'vehicle' as const } : {}) } : { nearbyPursuers: 0, raceIncident: false, failingToStop: false }) },
      { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager!.managedTrafficIds });
    else { campaign.elapsedS += dt; if (Math.abs(progressM - campaign.progressM) <= plausibleProgressStep(route, campaign.progressM, q.lateral, vehicle.speedMps)) campaign.progressM = progressM; }
    aiMs += performance.now() - t3;
    for (const rival of campaign.rivals) {
      const row = rivalRows.get(rival.id)!; if (rival.status !== 'racing' && rival.status !== 'servicing') continue;
      if (row.startS < 0) { row.startS = campaign.elapsedS; row.fromM = rival.progressM; row.lastM = rival.progressM; row.damage = rival.vehicle.damage.structure; }
      if (process.env.TCR_RIVAL_LOG && coordinator.physicalRivalIds.has(rival.id) !== rivalNear.has(rival.id)) { if (rivalNear.has(rival.id)) rivalNear.delete(rival.id); else { rivalNear.add(rival.id); rivalLog.set(rival.id, ['BECAME A BODY']); } }
      const moved = rival.progressM - row.lastM; row.lastM = rival.progressM; row.topMps = Math.max(row.topMps, rival.speedMps);
      if (coordinator.physicalRivalIds.has(rival.id)) { row.nearS += dt; row.nearM += moved; const body = rival.vehicle, at = coordinator.obstacles.find(o => o.id === rival.id); if (at && Math.abs(at.laneOffsetM) > route.sample(rival.progressM).width / 2 + 1.5 && body.speedMps > 5) row.offS += dt; } else { row.farS += dt; row.farM += moved; }
      if (process.env.TCR_RIVAL_LOG && coordinator.physicalRivalIds.has(rival.id)) {
        const track = rivalTrack.get(rival.id) ?? []; if (ticks % 18 === 0) { const v = rival.vehicle, o = coordinator.obstacles.find(x => x.id === rival.id), at = route.sample(rival.progressM), lead = coordinator.obstacles.filter(x => x.id !== rival.id && x.progressM > rival.progressM && x.progressM - rival.progressM < 80 && Math.abs(x.laneOffsetM) < 8).sort((a, b) => a.progressM - b.progressM)[0];
          track.push(`   ${rival.progressM.toFixed(0)} m, ${(rival.speedMps * 3.6).toFixed(0)} km/h, lateral ${o?.laneOffsetM.toFixed(1)}, slip ${(Math.atan2(v.lateralSpeedMps, Math.max(5, v.speedMps)) * 57.3).toFixed(1)}, steer ${(v.steeringAngleRad * 57.3).toFixed(1)}, ax ${v.accelerationMps2.toFixed(1)}, ay ${v.lateralAccelerationMps2.toFixed(1)}, load ${(Object.values(v.wheels).reduce((a, w) => a + w.normalLoadN, 0) / getVehicleDefinition(v.definitionId).massKg / 9.8).toFixed(2)}, nitro ${v.nitroActive}, bend ${(1 / Math.max(1e-4, base.curvatureAt!(rival.progressM))).toFixed(0)} m, grade ${(at.grade * 100).toFixed(1)}${lead ? `, ahead ${lead.id} ${(lead.progressM - rival.progressM).toFixed(0)} m lateral ${lead.laneOffsetM.toFixed(1)} ${(lead.speedMps * lead.direction * 3.6).toFixed(0)} km/h` : ''}`); if (track.length > 34) track.shift(); rivalTrack.set(rival.id, track); }
        const o = coordinator.obstacles.find(x => x.id === rival.id), out = !!o && Math.abs(o.laneOffsetM) > route.sample(rival.progressM).width / 2 + 1.2; if (out && !rivalOut.has(rival.id)) appendFileSync(process.env.TCR_RIVAL_LOG, `OFF ${rival.id} ${rival.carId} t${campaign.elapsedS.toFixed(1)}\n${track.slice(-18).join('\n')}\n`); if (out) rivalOut.add(rival.id); else if (o && Math.abs(o.laneOffsetM) < 4) rivalOut.delete(rival.id);
      } else rivalTrack.delete(rival.id);
      if (rival.vehicle.damage.structure > row.damage + .002) {
        row.hits++;
        if (process.env.TCR_RIVAL_LOG) appendFileSync(process.env.TCR_RIVAL_LOG, `${rival.id} ${rival.carId} t${campaign.elapsedS.toFixed(1)} damage ${row.damage.toFixed(2)} to ${rival.vehicle.damage.structure.toFixed(2)} road ${route.sample(rival.progressM).width.toFixed(1)} two-way ${route.twoWayAt(rival.progressM)}\n   ${(rivalLog.get(rival.id) ?? []).join(', ')}\n   near: ${coordinator.obstacles.filter(o => o.id !== rival.id && Math.abs(o.progressM - rival.progressM) < 60).map(o => `${o.id} ${(o.progressM - rival.progressM).toFixed(0)}m lat ${o.laneOffsetM.toFixed(1)} ${(o.speedMps * o.direction * 3.6).toFixed(0)}km/h`).join('; ')}\n`);
      } row.damage = Math.max(row.damage, rival.vehicle.damage.structure);
    }
    if (ticks % 60 === 0) {
      const near = [...coordinator.states].filter(([key]) => key.startsWith('traffic-')); seenCars += near.filter(([, v]) => Math.hypot(v.position.x - vehicle.position.x, v.position.z - vehicle.position.z) < 700).length; cars += campaign.traffic.agents.length; seenSamples++; bodiesMax = Math.max(bodiesMax, coordinator.states.size);
      const now = [...campaign.rivals].filter(rival => rival.status === 'racing').sort((a, b) => b.progressM - a.progressM).map(rival => rival.id).join(); if (order && now !== order) orderChanges++; order = now;
      if (watched) {
        const w = campaign.pursuit.wanted, units = campaign.worldActors!.ground.filter(a => a.kind === 'police' && a.status === 'responding' && a.quarryId === undefined); if (w?.total) police.firstOffenceS ??= campaign.elapsedS;
        if (campaign.pursuit.requestedGroundUnits > 0) { police.calledS ??= campaign.elapsedS; police.chasedS += .5; }
        const air = campaign.worldActors!.helicopter; if (air) { police.airS += .5; if (manager!.airGuidance) police.airSeesS += .5; } if (police.lightsS !== null && campaign.elapsedS > 20) police.slowestMps = Math.min(police.slowestMps, vehicle.speedMps);
        if (Math.round(campaign.elapsedS * 2) % 10 === 0) police.log.push(`${campaign.elapsedS.toFixed(0)}s ${(vehicle.speedMps * 3.6).toFixed(0)} heat ${campaign.pursuit.heat.toFixed(0)}/${campaign.pursuit.requestedGroundUnits} ${campaign.worldActors!.ground.filter(a => a.kind === 'police').map(a => `${a.id.slice(7)}${a.model.slice(7, 9)}${a.status[0]}${coordinator.states.has(a.id) ? '*' : ''}:${(a.progressM - campaign.progressM).toFixed(0)}@${(a.vehicle.speedMps * 3.6).toFixed(0)}`).join(' ')}${air ? ` AIR ${air.phase[0]}${manager!.airGuidance ? '+' : ''} ${Math.hypot(air.position.x - vehicle.position.x, air.position.z - vehicle.position.z).toFixed(0)}m@${(Math.hypot(air.velocity.x, air.velocity.z) * 3.6).toFixed(0)}` : ''}`);
        if (units.length) police.lightsS ??= campaign.elapsedS; police.unitsMax = Math.max(police.unitsMax, units.length); for (const u of units) { police.unitsSeen.add(u.id); police.topMps = Math.max(police.topMps, u.vehicle.speedMps); }
        const close = units.filter(u => coordinator.states.has(u.id) && Math.abs(u.progressM - campaign.progressM) < 150); if (close.length) police.within150S += .5; if (close.some(u => u.progressM > campaign.progressM)) police.aheadS += .5;
      }
    }
    if (process.env.TCR_POLICE_LOG && ticks % 24 === 0) for (const a of campaign.worldActors!.ground) if (a.kind === 'police' && coordinator.states.has(a.id)) { const v = a.vehicle, o = coordinator.obstacles.find(x => x.id === a.id), near = coordinator.obstacles.filter(x => x.id !== a.id && Math.abs(x.progressM - a.progressM) < 15).map(x => `${x.id}:${(x.progressM - a.progressM).toFixed(0)},${x.laneOffsetM.toFixed(1)}`).join(' '); appendFileSync(process.env.TCR_POLICE_LOG, `${a.id} ${a.model.slice(7, 12)} t${campaign.elapsedS.toFixed(1)} ${a.progressM.toFixed(0)}m ${(v.speedMps * 3.6).toFixed(0)}/${(a.targetSpeedMps * 3.6).toFixed(0)} lat ${o?.laneOffsetM.toFixed(1)}>${a.laneOffsetM.toFixed(1)} slip ${(Math.atan2(v.lateralSpeedMps, Math.max(5, v.speedMps)) * 57.3).toFixed(0)} ay ${v.lateralAccelerationMps2.toFixed(1)} R ${(1 / Math.max(1e-4, base.curvatureAt!(a.progressM))).toFixed(0)} dmg ${v.damage.structure.toFixed(2)} ${near}\n`); }
    if (hitNow && physics.lastImpact?.otherActorId?.startsWith('police-')) police.hits++;
    if (campaign.pursuit.wanted && campaign.pursuit.wanted.serial !== wantedSerial) { wantedSerial = campaign.pursuit.wanted.serial; if (campaign.pursuit.wanted.lastEvent === 'escaped') police.escapes++; }
    if (campaign.pursuit.stage === 'caught') police.caughtS ??= campaign.elapsedS;
    if (campaign.pursuit.stage === 'caught' && watched) break;
    // The campaign refuses a jump in progress, for good: the game would then never see the car move on.
    if (Math.abs(progressM - campaign.progressM) > 3) { progressStops++; hits.push(`PROGRESS STOPPED ${campaign.progressM.toFixed(0)} m at ${q.lateral.toFixed(1)}`); campaign.progressM = progressM; }
    if (campaign.status !== 'racing') { hits.push(`campaign ${campaign.status}: ${campaign.pursuit.stage}`); campaign.status = 'racing'; campaign.pursuit.stage = 'clear' as never; campaign.pursuit.heat = 0; }
    lastDistance = vehicle.distanceM; coordinator.synchronizeFar(campaign.rivals);
  }
  const timeS = ticks * dt, km = (campaign.progressM - fromM) / 1000;
  const report = { id, traffic: trafficLevel, fromKm: fromM / 1000, km: +km.toFixed(1), avgKmh: +(km / timeS * 3600).toFixed(1), over300Pct: +(atOver300 / ticks * 100).toFixed(1), over200Pct: +(over200 / ticks * 100).toFixed(1), peakKmh: Math.round(vehicle.peakSpeedMps * 3.6), impacts, carHits, totalled, recovers, slides, manoeuvres: autopilot.manoeuvreCount, offRoadS: +offRoadS.toFixed(1), damage: +vehicle.damage.structure.toFixed(3),
    ...(scenes ? { scenes: { passed: scenes.scenes.filter(s => s.closedFromM > fromM && s.closedFromM < campaign.progressM).map(s => `${(s.closedFromM / 1000).toFixed(1)} ${s.look} ${s.side}${s.lanesClosed}${s.shared ? ' shared' : ''}`), insideS: Object.fromEntries([...inside].map(([k, v]) => [k, +v.toFixed(1)])), ours: got.ours.size, theirs: got.theirs.size, longest, damaged: Object.fromEntries(sceneDamage) } } : {}),
    bins40Kmh: bins.map(n => Math.round(n / ticks * 100)), physicsMs: +(stepMs / ticks).toFixed(3), aiMs: +(aiMs / ticks).toFixed(3), timeS: Math.round(timeS), carsInView: +(seenCars / Math.max(1, seenSamples)).toFixed(1), carsTotal: +(cars / Math.max(1, seenSamples)).toFixed(1), bodiesMax, rivalOrderChanges: orderChanges,
    ...(process.env.TCR_POLICE ? { police: { ...police, lowestEnergy: +lowestEnergy.toFixed(3), endEnergy: +energyLeft(vehicle).fraction.toFixed(3), unitsSeen: police.unitsSeen.size, topKmh: Math.round(police.topMps * 3.6), topMps: undefined } } : {}),
    ...(trafficLevel >= 2 ? { rivals: campaign.rivals.map(rival => { const row = rivalRows.get(rival.id)!, kmh = (m: number, t: number) => t > 5 ? Math.round(m / t * 3.6) : null; return { id: rival.id, car: rival.carId, km: +((rival.progressM - row.fromM) / 1000).toFixed(2), nearKmh: kmh(row.nearM, row.nearS), farKmh: kmh(row.farM, row.farS), topKmh: Math.round(row.topMps * 3.6), hits: row.hits, damage: +row.damage.toFixed(2), offS: +row.offS.toFixed(1), status: rival.status, ...(rival.status === 'failed' ? { why: `${rival.history.at(-1)?.detail} ${JSON.stringify(rival.vehicle.damage)} ${(rival.progressM / 1000).toFixed(2)}` } : {}) }; }) } : {}), driverMs: +(driverMs / ticks).toFixed(3), driverWorstMs: +driverWorstMs.toFixed(1), waits, below300S: Object.fromEntries(Object.entries(below).map(([k, v]) => [k, +v.toFixed(1)])), handBacks, handBackKmh: handBackMps, passed, closestM: Number.isFinite(closestM) ? +closestM.toFixed(2) : null, loadStops, progressStops, airS: +airS.toFixed(2), offLineM: +offLineM.toFixed(2), hits: hits.slice(0, 40), slow: slow.slice(0, 20), slowest: [...slowest.values()].map(([v, s]) => [Math.round(s), Math.round(v)]) };
  try { manager?.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); } finally { physics.dispose(); }
  if (process.env.TCR_TRACE) writeFileSync(`${process.env.TCR_TRACE}-${id}-${fromM}.json`, JSON.stringify(trace));
  return report;
}

it.skipIf(!out)('measures watch mode on the streamed race route', async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  try {
    const race = await loadRaceWorldWithTerrains(raceWorldFetch()), rows: unknown[] = [], strip = buildRoadGeometry(race.route);
    // As the game's renderer: the continuous road strip measures progress, so a bend's vertices make no jumps.
    const roadChainageAt = buildRoadChainageSampler({ positions: new Float32Array(strip.positions), indices: new Uint32Array(strip.indices) }, strip.samples.map(sample => sample.chainage));
    for (const span of (process.env.TCR_LIVE_SPAN ?? '100:30000').split(',')) for (const id of (process.env.TCR_CARS ?? 'atlas-v16').split(',')) {
      const [from, to] = span.split(':').map(Number) as [number, number], row = await drive(race, roadChainageAt, id, from, Math.min(to, race.route.length - 60));
      rows.push(row); writeFileSync(out!, JSON.stringify(rows, null, 1));
    }
  } finally { vi.unstubAllGlobals(); }
}, 3_600_000);

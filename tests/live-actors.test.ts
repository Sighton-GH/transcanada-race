/**
 * Opt-in live run on the streamed Hope route with every road actor the game runs: physical
 * rivals, civilian traffic on both carriageways, fictional police and a fuel stop. A scripted
 * test driver (steering, throttle and brake only) drives the unmodified player car; the shared
 * Rapier world, streaming coverage and the game's actor managers do the rest, ticked in the
 * same order as TransCanadaGame.step. Pictures come from the software rasteriser (with
 * emissive lamps and light bars added unshaded, as the GPU does).
 *
 *   TCR_LIVE_ACTORS=assets/geodata/hope-drive/world TCR_LIVE_OUT=artifacts/temp/live-actors \
 *   npx vitest run tests/live-actors.test.ts --silent=false
 * TCR_LIVE_ONLY=police skips the start and runs the fuel stop and police chase alone.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { FuelStop } from '../src/app/fuel-stop';
import { PhysicsWorld } from '../src/app/physics-world';
import { stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCampaign, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import { createCarVisual, type CarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { createRoadVehicleVisual } from '../src/render/road-vehicles';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleInput, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { stationsForRoute, stationStopOffsetM } from '../src/world/fuel-stations';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { nullScene, nullWorld } from './support/null-scene';
import { chaseCamera, encodePng, prepareCardTextures, rasterScene, type RasterCamera } from './support/scene-raster';

const folder = process.env.TCR_LIVE_ACTORS;
const out = process.env.TCR_LIVE_OUT ?? 'artifacts/temp/live-actors';
const SKIP = /sky|dome|helper|probe/i;
const PLAYER = 'atlas-v16';

/** Speed limits for the test driver ahead of abrupt grade changes in the estimated profile (as the through-drive test). */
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

it.skipIf(!folder)('G09/G10/G11 live rivals, two-way traffic, a fuel stop and a police chase on the streamed Hope route', async () => {
  mkdirSync(out, { recursive: true });
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const shots: Array<{ file: string; caption: string; data: Record<string, unknown> }> = [];
  const log = (data: Record<string, unknown>) => process.stderr.write(JSON.stringify(data) + '\n');
  try {
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    await prepareCardTextures(scene);
    const surfaces = { useStreamedSurfaces: world.useStreamedSurfaces, installStreamedSurface: world.installStreamedSurface.bind(world) };
    const limits = gradeLimits(route), stations = stationsForRoute(route.id);
    const metadata: RouteMetadata = { id: route.id, hash: manifest.route.sha256, lengthM: route.length, availableLengthM: route.length, complete: false,
      progressIsContinuous: true, region: 'Coastal British Columbia', roadSpeedMps: 27.8, servicePointsM: stations.map(s => s.chainageM), trafficLanes: DIVIDED_FREEWAY_LANES };
    const visuals = new Map<string, CarVisual>();

    async function session(startM: number, seed: number) {
      const model = getVehicleDefinition(PLAYER), s = route.sample(startM), lane = crossSection(s.width).laneCentresM[0]!;
      const vehicle = createVehicleState(model, { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + model.cogHeightM + .05, z: s.z - Math.sin(s.heading) * lane });
      vehicle.heading = s.heading;
      const physics = await PhysicsWorld.create(null, null, vehicle);
      const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal });
      const campaign: CampaignState = createCampaign({ carId: model.id, vehicleIds: VEHICLES.map(v => v.id), seed, mode: 'campaign', initialWeather: 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18) });
      campaign.progressM = campaign.validatedProgressM = startM; campaign.worldActors = createWorldActors(seed);
      if (startM > 0) {
        // Rivals start at Horseshoe Bay; keep them out of a session that starts mid-route.
        for (const rival of campaign.rivals) rival.releaseS = 1e9;
        pilot.resetCoverage();
        const p = route.project(vehicle.position.x, vehicle.position.z, startM, 50);
        expect((await pilot.prepareCoverage(streamingDemand(vehicle, p, 1, 4))).ready).toBe(true);
        physics.setVehicle(vehicle);
      }
      const o = physics.origin;
      physics.rebase({ x: Math.round((vehicle.position.x - o.x) / 256) * 256, y: 0, z: Math.round((vehicle.position.z - o.z) / 256) * 256 });
      const coordinator = new PhysicalAgentCoordinator(physics, route);
      const manager = new WorldActorManager(coordinator, route, { terrainHeightAt: (x, z) => terrain.sampleHeight(x, z) });
      const fuelStop = new FuelStop(stations);
      let lastDistance = 0, required = '', budgetMisses = 0;
      const project = (state: Readonly<VehicleState>, near: number) => route.project(state.position.x, state.position.z, near, 100);
      /** One fixed step in TransCanadaGame.step order. */
      const step = async (input: VehicleInput) => {
        const grip = weatherGrip(campaign.weather), p = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
        const bodies = [{ state: vehicle as Readonly<VehicleState>, projection: p }, ...[...coordinator.states].map(([id, state]) => ({ state, projection: project(state, coordinator.getPhysicalProgress(id)) }))
          // As TransCanadaGame.handoffBodies: an actor leaving the installed collision is demoted, not pinned.
          .filter(b => Math.hypot(b.state.position.x - vehicle.position.x, b.state.position.z - vehicle.position.z) <= 250 || pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))];
        // As TransCanadaGame.handoffCanStep: pin every body, keep the safe envelope, prefetch 4 s ahead.
        pilot.setOccupiedCollisionSpans(bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1)).filter(span => pilot.hasInstalledCollision(span)));
        const demandFor = (latency: number) => ({ ...streamingDemand(vehicle, p, grip, latency), actorSpans: bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1 + latency)) });
        const safe = demandFor(0), demand = demandFor(4), readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
        if (!readiness.ready || key !== required) {
          // As the game: a prefetch that would exceed the two-tile budget (a far actor plus the road ahead) is
          // dropped and retried later; driving goes on while the safe envelope is installed.
          try { await pilot.prepareCoverage(demand, safe); } catch (error) { budgetMisses++; if (!/budget/.test(String(error))) throw error; }
          required = key;
        }
        if (!pilot.readiness(safe).ready) log({ unsafe: p.chainage, safe: pilot.readiness(safe).requiredTileIds, installed: pilot.diagnostics(p.chainage).ids, bodies: bodies.map(b => [b.state.definitionId, Math.round(b.projection.chainage), Math.round(b.state.speedMps)]) });
        expect(pilot.readiness(safe).ready).toBe(true);
        const context: PhysicalAgentContext = { playerProgressM: campaign.progressM, elapsedS: campaign.elapsedS, routeMetadata: metadata, environment: { grip },
          hasPromotionCoverage: (state, progressM) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), grip, 1)) };
        manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
        pilot.setOccupiedCollisionSpans(bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1)).filter(span => pilot.hasInstalledCollision(span)));
        const service = ['requested', 'approaching', 'connecting', 'transferring'].includes(vehicle.service.phase), atStation = !!fuelStop.station(vehicle, p);
        physics.step(input, { grip, gradeRad: Math.atan(p.sample.grade), service: service ? { partnerPresent: atStation, resource: vehicle.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation } : undefined });
        coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, dt);
        const q = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
        const message = fuelStop.update(vehicle, q, dt); if (message) log({ fuelStop: message });
        const ox = vehicle.position.x - physics.origin.x, oz = vehicle.position.z - physics.origin.z;
        if (Math.hypot(ox, oz) > 2048) physics.rebase({ x: Math.round(ox / 256) * 256, y: 0, z: Math.round(oz / 256) * 256 });
        // As the game: the road strip disambiguates turns and nearby carriageways.
        stepCampaign(campaign, dt, { progressM: world.roadChainageAt(vehicle.position, q.chainage) ?? q.chainage, speedMps: vehicle.speedMps, distanceDeltaM: vehicle.distanceM - lastDistance, damage: vehicle.damage.structure,
          energyFraction: vehicle.fuelL / model.fuelCapacityL, onRoad: true, serviceActive: service, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop, seenByPolice: manager.seenByPolice, witness: manager.witness },
        { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
        lastDistance = vehicle.distanceM;
        coordinator.synchronizeFar(campaign.rivals);
        if (vehicle.destroyed || physics.belowStreamedFloor(vehicle.position.y) || q.distance > q.sample.width / 2 + 6) throw new Error(`Test driver lost the road at ${q.chainage.toFixed(0)} m`);
      };
      /** Test driver: hold a lateral offset and speed, braking for anything ahead in the lane. */
      const drive = (laneOffsetM: number, targetSpeedMps: number, stopM?: number): VehicleInput => {
        const p = campaign.progressM, c = crossSection(route.sample(p).width);
        const obstacles: RouteFollowerObstacle[] = [...coordinator.states].filter(([id]) => campaign.worldActors?.ground.some(a => a.id === id) || campaign.rivals.some(r => r.id === id)).map(([id, state]) => {
          const d = getVehicleDefinition(state.definitionId), pr = project(state, coordinator.getPhysicalProgress(id));
          return { id, progressM: pr.chainage, laneOffsetM: pr.lateral, direction: Math.cos(state.heading - pr.sample.heading) < 0 ? -1 : 1, speedMps: Math.max(0, state.speedMps), lengthM: d.lengthM, widthM: d.widthM };
        });
        return routeFollowingControl(vehicle, route, { progressM: p, laneOffsetM, targetSpeedMps: Math.min(targetSpeedMps, limits[Math.floor(p)]!), endM: route.length, grip: 1, obstacles, stopM, headwayS: 1.2, laneLimitsM: [c.leftEdgeM + 1.1, c.pavedRightM - 1.1] }).input;
      };
      const dispose = () => { manager.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); physics.dispose(); };
      return { vehicle, physics, campaign, coordinator, manager, step, drive, dispose, model, budgetMisses: () => budgetMisses };
    }
    type Session = Awaited<ReturnType<typeof session>>;

    const draw = (f: Session) => {
      const live = new Set<string>(['player']);
      const pose = (id: string, state: Readonly<VehicleState>, lights = false, phase = 0) => {
        let visual = visuals.get(id);
        if (!visual) { const def = getVehicleDefinition(state.definitionId); visual = id === 'player' ? createCarVisual(scene, def, true) : def.bodyStyle && def.bodyStyle !== 'hypercar' ? createRoadVehicleVisual(scene, def) : createCarVisual(scene, def, false); visuals.set(id, visual); }
        live.add(id); visual.root.setEnabled(true);
        visual.root.position.set(state.position.x, state.position.y, state.position.z);
        const r = state.rotation; visual.root.rotationQuaternion = r ? new Quaternion(r.x, r.y, r.z, r.w) : Quaternion.FromEulerAngles(0, state.heading, 0);
        visual.update(state, state.accelerationMps2 < -.5); visual.setEmergency?.(lights, phase, false);
      };
      pose('player', f.vehicle);
      for (const [id, state] of f.coordinator.states) { const actor = f.campaign.worldActors?.ground.find(a => a.id === id); pose(id, state, actor?.emergencyLights ?? false, actor?.lightPhaseS ?? 0); }
      for (const [id, visual] of visuals) if (!live.has(id)) visual.root.setEnabled(false);
    };
    const roster = (f: Session) => [...f.coordinator.states].map(([id, state]) => {
      const p = route.project(state.position.x, state.position.z, f.coordinator.getPhysicalProgress(id), 100), actor = f.campaign.worldActors?.ground.find(a => a.id === id);
      return { id, kind: actor?.kind ?? 'rival', aheadM: Math.round(p.chainage - f.campaign.progressM), lateralM: +p.lateral.toFixed(1), kmh: Math.round(state.speedMps * 3.6), ...(actor?.kind === 'police' ? { status: actor.status } : {}) };
    }).filter(a => Math.abs(a.aheadM) < 400);
    const shoot = (f: Session, file: string, camera: RasterCamera, caption: string, data: Record<string, unknown> = {}) => {
      draw(f);
      if (process.env.TCR_LIVE_DEBUG) for (const [id, v] of visuals) if (v.root.isEnabled()) { const b = v.root.getHierarchyBoundingVectors(true); log({ vis: id, enabled: v.meshes.filter(m => m.isEnabled() && m.isVisible).length, of: v.meshes.length, min: [b.min.x.toFixed(1), b.min.y.toFixed(1), b.min.z.toFixed(1)], max: [b.max.x.toFixed(1), b.max.y.toFixed(1), b.max.z.toFixed(1)], cam: camera.eye }); }
      world.update(0, 0, 'summer', { x: camera.eye.x, z: camera.eye.z });
      writeFileSync(join(out, file), encodePng(rasterScene(scene, camera, { skip: SKIP, emissive: true })));
      const shot = { file, caption, data: { km: +(f.campaign.progressM / 1000).toFixed(2), kmh: Math.round(f.vehicle.speedMps * 3.6), heat: Math.round(f.campaign.pursuit.heat), stage: f.campaign.pursuit.stage, nearby: roster(f), ...data } };
      shots.push(shot); log(shot);
    };
    const behindHigh = (f: Session, back = 22, up = 7) => chaseCamera(f.vehicle.position, f.vehicle.heading, back, up, -.2);
    const lookBack = (f: Session) => { const v = f.vehicle, h = v.heading; return { eye: { x: v.position.x + Math.sin(h) * 14, y: v.position.y + 4.5, z: v.position.z + Math.cos(h) * 14 }, heading: h + Math.PI, pitch: -.14, fovDeg: 62 }; };
    const overhead = (f: Session, upM = 70) => ({ eye: { x: f.vehicle.position.x, y: f.vehicle.position.y + upM, z: f.vehicle.position.z }, heading: f.vehicle.heading, pitch: -1.5, fovDeg: 70 });

    // 1. Horseshoe Bay start: the field leaves the queue around the player, traffic both ways.
    if (process.env.TCR_LIVE_ONLY !== 'police') {
      const f = await session(0, 0x7c2026);
      try {
        const rivalsSeen = new Set<string>();
        let n = 1, passShots = 0, oncoming = 0, sameWay = 0, shotOncoming = false;
        for (let i = 0; i < 120 * 100; i++) {
          await f.step(f.drive(crossSection(route.sample(f.campaign.progressM).width).laneCentresM[0]!, 22));
          const near = roster(f);
          for (const a of near) if (a.kind === 'rival' && Math.abs(a.aheadM) < 150) rivalsSeen.add(a.id);
          oncoming = Math.max(oncoming, near.filter(a => a.kind === 'civilian' && a.lateralM < -6).length);
          sameWay = Math.max(sameWay, near.filter(a => a.kind === 'civilian' && a.lateralM > -6).length);
          if (i === 120 * 6 || i === 120 * 14 || i === 120 * 30) {
            shoot(f, `${String(n++).padStart(2, '0')}-start-rivals-lookback.png`, lookBack(f), 'Start: the field coming up behind the player (looking back)');
            shoot(f, `${String(n++).padStart(2, '0')}-start-rivals-overhead.png`, overhead(f, 110), 'Start: from 110 m above the player');
          }
          if (passShots < 3 && i > 120 * 6 && i % 120 === 0 && near.some(a => a.kind === 'rival' && a.aheadM > 12 && a.aheadM < 60)) {
            passShots++; shoot(f, `${String(n++).padStart(2, '0')}-rival-passing.png`, behindHigh(f, 16, 5), 'A rival passing the player');
          }
          if (!shotOncoming && near.some(a => a.kind === 'civilian' && a.lateralM < -6 && a.aheadM > 20 && a.aheadM < 90)) {
            shotOncoming = true;
            shoot(f, `${String(n++).padStart(2, '0')}-oncoming-traffic.png`, behindHigh(f, 12, 4), 'Oncoming civilian traffic on the other carriageway');
            shoot(f, `${String(n++).padStart(2, '0')}-oncoming-overhead.png`, overhead(f, 60), 'Both carriageways from 60 m above');
          }
        }
        log({ phase: 'start', km: f.campaign.progressM / 1000, rivalsSeenWithin150m: rivalsSeen.size, maxOncomingNear: oncoming, maxSameWayNear: sameWay, impacts: f.physics.impactCount });
        expect(rivalsSeen.size).toBeGreaterThan(2);
        expect(oncoming).toBeGreaterThan(0);
      } finally { f.dispose(); }
    }

    // 2. Langley: low on fuel, pull in at the Exit 58 stop and fill up; then a police chase.
    {
      const station = stations.find(s => s.chainageM > 56000)!;
      const f = await session(station.chainageM - 1800, 0x9a2026);
      try {
        f.vehicle.fuelL = f.model.fuelCapacityL * .08;
        f.campaign.worldActors!.nextDispatchS = 1e9; // no patrol until the fuel stop is done
        let n = 20, approachShot = false;
        const stopOffset = () => stationStopOffsetM(route.sample(f.campaign.progressM), f.model.widthM);
        for (let i = 0; i < 120 * 120 && !(f.vehicle.service.phase === 'complete'); i++) {
          const toGo = station.chainageM - f.campaign.progressM;
          const lane = toGo < 450 ? stopOffset() : crossSection(route.sample(f.campaign.progressM).width).laneCentresM[0]!;
          await f.step(f.drive(lane, toGo < 450 ? 16 : 25, station.chainageM));
          if (!approachShot && toGo < 120) { approachShot = true; shoot(f, `${n++}-fuel-approach.png`, behindHigh(f, 14, 5), `Pulling in at Exit ${station.exit} (${station.place})`, { fuelL: +f.vehicle.fuelL.toFixed(1) }); }
          if (f.vehicle.service.phase === 'transferring' && i % (120 * 4) === 0) log({ fuel: f.vehicle.fuelL.toFixed(1), phase: f.vehicle.service.phase });
        }
        const before = f.model.fuelCapacityL * .08;
        const h = f.vehicle.heading, v = f.vehicle.position;
        shoot(f, `${n++}-fuel-forecourt.png`, { eye: { x: v.x + Math.cos(h) * 30 - Math.sin(h) * 22, y: v.y + 10, z: v.z - Math.sin(h) * 30 - Math.cos(h) * 22 }, heading: h - .85, pitch: -.24, fovDeg: 62 }, 'The modelled Exit 58 forecourt beside the eastbound shoulder');
        // From the road ahead, looking back at the car stopped on the shoulder beside the pumps.
        shoot(f, `${n++}-fuel-filled.png`, { eye: { x: v.x + Math.sin(h) * 26 - Math.cos(h) * 5, y: v.y + 3.5, z: v.z + Math.cos(h) * 26 + Math.sin(h) * 5 }, heading: h + Math.PI + .2, pitch: -.08, fovDeg: 60 },
          'Stopped at the pumps, tank full', { fuelL: +f.vehicle.fuelL.toFixed(1), filledL: +(f.vehicle.fuelL - before).toFixed(1), stopKm: +(f.campaign.progressM / 1000).toFixed(3) });
        expect(f.vehicle.service.phase).toBe('complete');
        expect(f.vehicle.fuelL / f.model.fuelCapacityL).toBeGreaterThan(.95);

        // Back on the freeway at 170 km/h. A patrol is dispatched ahead; passing it at that speed starts a response.
        f.campaign.worldActors!.nextDispatchS = f.campaign.elapsedS + 2;
        n = 40;
        let seenRacing = -1, firstResponse = -1, pulledOver = -1, nextShot = 0, chaseGapMin = Infinity, chaseGapMax = 0, chaseSamples = 0;
        const fast = 170 / 3.6;
        for (let i = 0; i < 120 * 420 && f.campaign.status !== 'restart-required'; i++) {
          const t = f.campaign.elapsedS, c = crossSection(route.sample(f.campaign.progressM).width);
          const units = (f.campaign.worldActors?.ground ?? []).filter(a => a.kind === 'police');
          const responding = units.filter(a => a.status === 'responding');
          const behind = responding.map(a => f.campaign.progressM - a.progressM).filter(g => g > 0);
          if (seenRacing < 0 && f.manager.observedRaceIncident) seenRacing = t;
          if (firstResponse < 0 && responding.length) firstResponse = t;
          // Once the unit has had 25 s to close, record how far back it stays while the player keeps going.
          if (firstResponse >= 0 && t - firstResponse > 25 && pulledOver < 0) { const g = behind.length ? Math.min(...behind) : Infinity; chaseGapMin = Math.min(chaseGapMin, g); chaseGapMax = Math.max(chaseGapMax, g); chaseSamples++; }
          // 45 s into the response the driver gives up, pulls onto the shoulder and stops.
          if (pulledOver < 0 && firstResponse >= 0 && t - firstResponse > 45) pulledOver = t;
          await f.step(pulledOver >= 0 ? f.drive(c.pavedRightM - 1.3, 0) : f.drive(c.laneCentresM[c.lanes - 1]!, fast));
          if (firstResponse >= 0 && t >= nextShot) {
            nextShot = t + (pulledOver >= 0 ? 4 : 6);
            const tag = pulledOver >= 0 ? 'pulled-over' : 'chase';
            const unit = responding.filter(a => a.progressM < f.campaign.progressM).sort((a, b) => b.progressM - a.progressM)[0];
            shoot(f, `${n++}-police-${tag}-behind.png`, unit ? chaseCamera(unit.vehicle.position, unit.vehicle.heading, 14, 4.5, -.1) : behindHigh(f, 30, 8), unit ? `Police ${tag === 'chase' ? 'chase' : 'stop'}: behind the pursuing unit, the player ahead` : `Police ${tag}: high chase view`);
            shoot(f, `${n++}-police-${tag}-lookback.png`, lookBack(f), `Police ${tag === 'chase' ? 'chase' : 'stop'}: looking back from ahead of the player`);
          }
          if (i % (120 * 10) === 0) log({ t: t.toFixed(0), km: (f.campaign.progressM / 1000).toFixed(2), kmh: Math.round(f.vehicle.speedMps * 3.6), heat: f.campaign.pursuit.heat.toFixed(0), stage: f.campaign.pursuit.stage, police: units.map(a => [a.id, a.status, Math.round(a.progressM - f.campaign.progressM), Math.round(a.vehicle.speedMps * 3.6)]) });
        }
        shoot(f, `${n++}-police-caught-lookback.png`, lookBack(f), 'Caught: the run stops for a checkpoint restore');
        log({ phase: 'chase', seenRacingAtS: seenRacing, firstResponseAtS: firstResponse, chaseGapMinM: chaseGapMin, chaseGapMaxM: chaseGapMax, chaseSamples, pulledOverAtS: pulledOver, endS: f.campaign.elapsedS, stage: f.campaign.pursuit.stage, status: f.campaign.status, impacts: f.physics.impactCount, lastImpact: f.physics.lastImpact });
        expect(firstResponse).toBeGreaterThan(0);
        // It keeps up with a player holding 170 km/h, following within about 150 m.
        expect(chaseSamples).toBeGreaterThan(0); expect(chaseGapMax).toBeLessThan(150);
        expect(f.physics.impactCount).toBe(0);
        expect(f.campaign.pursuit.stage).toBe('caught');
        expect(f.campaign.status).toBe('restart-required');
      } finally { f.dispose(); }
    }
    writeFileSync(join(out, 'shots.json'), JSON.stringify(shots, null, 2) + '\n');
    for (const visual of visuals.values()) visual.dispose();
    world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 3_600_000);

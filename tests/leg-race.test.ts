/**
 * Opt-in live run of the Hope to Cache Creek stage (Highway 1 through the Fraser Canyon) with
 * every road actor the game runs: physical rivals from the stage's start grid, civilian traffic
 * in both directions on the undivided road, police and the canyon fuel stops. The world is
 * served the way the game serves a later stage (its own folder under /world/legs/), and the
 * route metadata, checkpoints and finish come from the stage session, as in TransCanadaGame.
 * A scripted test driver (steering, throttle and brake only) drives the unmodified player car,
 * ticked in TransCanadaGame.step order. Pictures come from the software rasteriser.
 *
 *   TCR_LEG_RACE=assets/geodata/hwy1-hope-cache-creek/world TCR_LEG_OUT=artifacts/temp/leg-race \
 *   npx vitest run tests/leg-race.test.ts --silent=false
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { FuelStop } from '../src/app/fuel-stop';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { PhysicsWorld } from '../src/app/physics-world';
import { RaceLegSession } from '../src/app/race-leg';
import { stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCampaign, drainCheckpointEvents, stepCampaign, weatherGrip } from '../src/race';
import { legHud } from '../src/race/legs';
import type { CampaignState, CheckpointEvent, RouteMetadata } from '../src/race/types';
import { createCarVisual, type CarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { createRoadVehicleVisual } from '../src/render/road-vehicles';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleInput, type VehicleState } from '../src/vehicles';
import { twoWayLaneCentres, undividedSection } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { nullScene, nullWorld } from './support/null-scene';
import { chaseCamera, encodePng, prepareCardTextures, rasterScene, type RasterCamera } from './support/scene-raster';

const folder = process.env.TCR_LEG_RACE;
const out = process.env.TCR_LEG_OUT ?? 'artifacts/temp/leg-race';
const SKIP = /sky|dome|helper|probe/i;
const PLAYER = 'atlas-v16';

/** Speed limits for the test driver ahead of abrupt grade changes and tight bends. */
function driverLimits(route: WorldRoute) {
  const limits = new Float32Array(Math.ceil(route.length) + 1).fill(60);
  let last = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!, grade = (b.y - a.y) / (b.chainage - a.chainage), change = Math.abs(grade - last); last = grade;
    if (change < .035) continue;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 10); m++) limits[m] = Math.min(limits[m]!, change > .1 ? 7 : 14);
  }
  // Canyon bends: hold a lateral acceleration of about 3 m/s² from 150 m before each.
  for (let m = 0; m < route.length - 10; m += 5) {
    const turn = Math.abs(route.sample(m + 10).heading - route.sample(m).heading), bend = Math.min(turn, 2 * Math.PI - turn) / 10;
    if (bend < 1e-4) continue;
    const v = Math.sqrt(3 / bend);
    for (let k = Math.max(0, m - 150); k <= m + 10 && k < limits.length; k++) limits[k] = Math.min(limits[k]!, v);
  }
  return limits;
}

it.skipIf(!folder)('G09/G10/G24 the Hope to Cache Creek stage: grid start, two-way traffic, Yale checkpoint and the Cache Creek finish', async () => {
  mkdirSync(out, { recursive: true });
  const stage = RaceLegSession.fromLocation('?leg=hope-cache-creek', null), leg = stage.leg;
  expect(stage.isFirst).toBe(false);
  const served = `/world/legs/${leg.id}/`;
  // As the built site: the stage's world package sits in its own folder; the game asks for /world/... .
  const inner: typeof fetch = async input => {
    const path = String(input);
    if (!path.startsWith(served) || !/^[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error(`Unexpected world URL ${path}`);
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice(served.length)))));
  };
  const fetcher = stage.worldFetch(inner);
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const shots: Array<{ file: string; caption: string; data: Record<string, unknown> }> = [];
  const log = (data: Record<string, unknown>) => process.stderr.write(JSON.stringify(data) + '\n');
  try {
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
    expect(route.id).toBe(leg.routeId);
    expect(route.undivided).toBe(true);
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    await prepareCardTextures(scene);
    const surfaces = { useStreamedSurfaces: world.useStreamedSurfaces, installStreamedSurface: world.installStreamedSurface.bind(world) };
    const limits = driverLimits(route), stations = stationsForRoute(route.id);
    const metadata: RouteMetadata = stage.routeMetadata({ canonicalChainageOffsetM: route.data.nationalChainageOffsetMetres, id: route.id, hash: manifest.route.sha256, lengthM: route.length,
      availableLengthM: route.length, complete: false, region: 'Coastal British Columbia', progressIsContinuous: true, roadSpeedMps: 27.8, servicePointsM: stations.map(s => s.chainageM) });
    const visuals = new Map<string, CarVisual>();
    const ourLane = (m: number) => twoWayLaneCentres(route.sample(m).width).ours[0]!;

    async function session(startM: number, seed: number) {
      const model = getVehicleDefinition(PLAYER), s = route.sample(startM), lane = ourLane(startM);
      const vehicle = createVehicleState(model, { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + model.cogHeightM + .05, z: s.z - Math.sin(s.heading) * lane });
      vehicle.heading = s.heading;
      const physics = await PhysicsWorld.create(null, null, vehicle);
      const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex,
        { waterLevelLocal: terrain.waterLevelLocal }, fetcher);
      const campaign: CampaignState = createCampaign(stage.carriedOptions({ canonicalChainageOffsetM: route.data.nationalChainageOffsetMetres, carId: model.id, vehicleIds: VEHICLES.map(v => v.id), seed,
        mode: 'campaign', initialWeather: 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18) }));
      campaign.worldActors = createWorldActors(seed);
      // As the game: a new stage puts the player and the field on its start grid. The field
      // starts there; keep it out of a session that starts mid-stage.
      if (startM === stage.gridM) stage.placeOnGrid(campaign);
      else { campaign.progressM = campaign.validatedProgressM = startM; for (const rival of campaign.rivals) rival.releaseS = 1e9; }
      expect(campaign.progressM).toBe(startM);
      // As TransCanadaGame.installHandoffPose: install the start's collision, then place the car.
      pilot.resetCoverage();
      const start = route.project(vehicle.position.x, vehicle.position.z, startM, 50);
      expect((await pilot.prepareCoverage(streamingDemand(vehicle, start, 1, 4))).ready).toBe(true);
      physics.setVehicle(vehicle);
      const o = physics.origin;
      physics.rebase({ x: Math.round((vehicle.position.x - o.x) / 256) * 256, y: 0, z: Math.round((vehicle.position.z - o.z) / 256) * 256 });
      const coordinator = new PhysicalAgentCoordinator(physics, route);
      const manager = new WorldActorManager(coordinator, route, { terrainHeightAt: (x, z) => terrain.sampleHeight(x, z) });
      const fuelStop = new FuelStop(stations, true), finish = HopePreviewFinish.forLeg(route, leg)!;
      const events: CheckpointEvent[] = [];
      let lastDistance = 0, required = '', budgetMisses = 0, finished = false;
      const project = (state: Readonly<VehicleState>, near: number) => route.project(state.position.x, state.position.z, near, 100);
      /** One fixed step in TransCanadaGame.step order. */
      const step = async (driverInput: VehicleInput) => {
        const grip = weatherGrip(campaign.weather), p = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
        const bodies = [{ state: vehicle as Readonly<VehicleState>, projection: p }, ...[...coordinator.states].map(([id, state]) => ({ state, projection: project(state, coordinator.getPhysicalProgress(id)) }))
          .filter(b => Math.hypot(b.state.position.x - vehicle.position.x, b.state.position.z - vehicle.position.z) <= 250 || pilot.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, grip, 1)))];
        pilot.setOccupiedCollisionSpans(bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1)).filter(span => pilot.hasInstalledCollision(span)));
        const demandFor = (latency: number) => ({ ...streamingDemand(vehicle, p, grip, latency), actorSpans: bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1 + latency)) });
        const safe = demandFor(0), demand = demandFor(4), readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
        if (!readiness.ready || key !== required) {
          try { await pilot.prepareCoverage(demand, safe); } catch (error) { budgetMisses++; if (!/budget/.test(String(error))) throw error; }
          required = key;
        }
        expect(pilot.readiness(safe).ready).toBe(true);
        const context: PhysicalAgentContext = { playerProgressM: campaign.progressM, elapsedS: campaign.elapsedS, routeMetadata: metadata, environment: { grip },
          hasPromotionCoverage: (state, progressM) => pilot.hasInstalledCollision(stoppingCollisionSpan(route, state, project(state, progressM), grip, 1)) };
        manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context);
        pilot.setOccupiedCollisionSpans(bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, grip, 1)).filter(span => pilot.hasInstalledCollision(span)));
        const input = finish.beforeStep(campaign, vehicle, p, grip, driverInput, coordinator.states);
        const service = ['requested', 'approaching', 'connecting', 'transferring'].includes(vehicle.service.phase), atStation = !!fuelStop.station(vehicle, p);
        physics.step(input, { grip, gradeRad: Math.atan(p.sample.grade), service: service ? { partnerPresent: atStation, resource: vehicle.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation } : undefined });
        coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, dt);
        const q = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
        fuelStop.update(vehicle, q, dt);
        const ox = vehicle.position.x - physics.origin.x, oz = vehicle.position.z - physics.origin.z;
        if (Math.hypot(ox, oz) > 2048) physics.rebase({ x: Math.round(ox / 256) * 256, y: 0, z: Math.round(oz / 256) * 256 });
        const progressM = q.chainage > finish.line - 100 ? q.chainage : world.roadChainageAt(vehicle.position) ?? q.chainage;
        stepCampaign(campaign, dt, { progressM, speedMps: vehicle.speedMps, distanceDeltaM: vehicle.distanceM - lastDistance, damage: vehicle.damage.structure,
          energyFraction: vehicle.fuelL / model.fuelCapacityL, onRoad: true, serviceActive: service, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop },
        { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
        lastDistance = vehicle.distanceM;
        coordinator.synchronizeFar(campaign.rivals);
        events.push(...drainCheckpointEvents(campaign));
        if (finish.afterStep(campaign, vehicle, p, q, coordinator.physicalRivalIds)) finished = true;
        if (vehicle.destroyed || physics.belowStreamedFloor(vehicle.position.y) || q.distance > q.sample.width / 2 + 6) throw new Error(`Test driver lost the road at ${q.chainage.toFixed(0)} m: ${JSON.stringify({ destroyed: vehicle.destroyed, y: vehicle.position.y, roadY: q.sample.y, below: physics.belowStreamedFloor(vehicle.position.y), distance: q.distance, width: q.sample.width, lateral: q.lateral })}`);
      };
      /** Test driver: hold a lateral offset and speed on our side of the centre line, braking for anything ahead. */
      const drive = (laneOffsetM: number, targetSpeedMps: number): VehicleInput => {
        const p = campaign.progressM, w = route.sample(p).width, t = twoWayLaneCentres(w), c = undividedSection(w);
        const obstacles: RouteFollowerObstacle[] = [...coordinator.states].map(([id, state]) => {
          const d = getVehicleDefinition(state.definitionId), pr = project(state, coordinator.getPhysicalProgress(id));
          return { id, progressM: pr.chainage, laneOffsetM: pr.lateral, direction: Math.cos(state.heading - pr.sample.heading) < 0 ? -1 : 1, speedMps: Math.max(0, state.speedMps), lengthM: d.lengthM, widthM: d.widthM };
        });
        return routeFollowingControl(vehicle, route, { progressM: p, laneOffsetM, targetSpeedMps: Math.min(targetSpeedMps, limits[Math.floor(p)]!), endM: route.length, grip: 1, obstacles, headwayS: 1.2,
          laneLimitsM: [t.centreLineM + 1.1, c.pavedRightM - 1.1] }).input;
      };
      const dispose = () => { manager.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); physics.dispose(); };
      return { vehicle, physics, campaign, coordinator, manager, step, drive, dispose, model, finish, events, finished: () => finished, budgetMisses: () => budgetMisses };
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
      const centre = twoWayLaneCentres(p.sample.width).centreLineM;
      return { id, kind: actor?.kind ?? 'rival', aheadM: Math.round(p.chainage - f.campaign.progressM), lateralM: +p.lateral.toFixed(1), oncoming: Math.cos(state.heading - p.sample.heading) < 0,
        leftOfCentre: p.lateral < centre, kmh: Math.round(state.speedMps * 3.6) };
    }).filter(a => Math.abs(a.aheadM) < 400);
    /** Every vehicle near the player stays on the pavement (rivals, traffic and police alike). */
    const offRoad: Array<Record<string, unknown>> = [];
    const checkOnRoad = (f: Session) => {
      for (const a of roster(f)) {
        const paved = undividedSection(route.sample(Math.max(0, Math.min(route.length, f.campaign.progressM + a.aheadM))).width).pavedRightM;
        if (Math.abs(a.lateralM) <= paved + .5) continue;
        const g = f.campaign.worldActors?.ground.find(x => x.id === a.id);
        offRoad.push({ t: +f.campaign.elapsedS.toFixed(1), ...a, chainage: Math.round(f.campaign.progressM + a.aheadM), status: g?.status ?? f.campaign.rivals.find(x => x.id === a.id)?.status });
        if (offRoad.length <= 10) log({ offRoad: offRoad.at(-1)! });
      }
    };
    const shoot = (f: Session, file: string, camera: RasterCamera | 'driver', caption: string, data: Record<string, unknown> = {}) => {
      draw(f);
      const player = visuals.get('player')!;
      let cam: RasterCamera;
      if (camera === 'driver') {
        const eye = Vector3.TransformCoordinates(player.cockpitEye, player.root.computeWorldMatrix(true));
        player.root.setEnabled(false);
        cam = { eye: { x: eye.x, y: eye.y, z: eye.z }, heading: f.vehicle.heading, pitch: -.04, fovDeg: 70 };
      } else cam = camera;
      world.update(0, 0, 'summer', { x: cam.eye.x, z: cam.eye.z });
      writeFileSync(join(out, file), encodePng(rasterScene(scene, cam, { skip: SKIP, emissive: true })));
      player.root.setEnabled(true);
      const hud = legHud(leg, f.campaign.progressM, f.campaign.status === 'finished');
      const shot = { file, caption, data: { stageKm: +(f.campaign.progressM / 1000).toFixed(2), kmh: Math.round(f.vehicle.speedMps * 3.6), hud, nearby: roster(f), ...data } };
      shots.push(shot); log(shot);
    };
    const chase = (f: Session, back = 8.5, up = 3) => chaseCamera(f.vehicle.position, f.vehicle.heading, back, up, -.12);
    const lookBack = (f: Session) => { const v = f.vehicle, h = v.heading; return { eye: { x: v.position.x + Math.sin(h) * 14, y: v.position.y + 4.5, z: v.position.z + Math.cos(h) * 14 }, heading: h + Math.PI, pitch: -.14, fovDeg: 62 }; };
    const overhead = (f: Session, upM = 70) => ({ eye: { x: f.vehicle.position.x, y: f.vehicle.position.y + upM, z: f.vehicle.position.z }, heading: f.vehicle.heading, pitch: -1.5, fovDeg: 70 });

    // 1. The grid at Hope: the field leaves around the player; traffic both ways on the two-lane road.
    {
      expect(stage.gridM).toBeGreaterThan(5);
      const f = await session(stage.gridM, 0x2c2026);
      try {
        const rivalsSeen = new Set<string>();
        const civilians = { ahead: 0, oncoming: 0 };
        let oncomingSeen = 0, oncomingOnOurSide = 0, sameWaySeen = 0, shotOncoming = false, passShots = 0;
        for (let i = 0; i < 120 * 90; i++) {
          if (i === 120 * 4) { shoot(f, '01-start-grid-driver.png', 'driver', 'Stage 2 start at Hope: driver\'s eye, the field leaving the grid'); shoot(f, '02-start-grid-chase.png', chase(f), 'Stage 2 start at Hope: chase view, the field leaving the grid'); shoot(f, '03-start-grid-overhead.png', overhead(f, 90), 'The start at Hope from 90 m above'); }
          await f.step(f.drive(ourLane(f.campaign.progressM), 24));
          const near = roster(f);
          if (i % 60 === 0) { checkOnRoad(f); const ground = f.campaign.worldActors?.ground ?? []; civilians.ahead = Math.max(civilians.ahead, ground.filter(a => a.kind === 'civilian' && a.direction > 0).length); civilians.oncoming = Math.max(civilians.oncoming, ground.filter(a => a.kind === 'civilian' && a.direction < 0).length); }
          for (const a of near) if (a.kind === 'rival' && Math.abs(a.aheadM) < 150) rivalsSeen.add(a.id);
          for (const a of near.filter(a => a.kind === 'civilian')) {
            if (a.oncoming) { oncomingSeen++; if (!a.leftOfCentre && Math.abs(a.aheadM) < 200) oncomingOnOurSide++; } else sameWaySeen++;
          }
          if (i === 120 * 8) { shoot(f, '04-start-rivals-lookback.png', lookBack(f), 'Leaving Hope: the field behind the player (looking back)'); shoot(f, '05-start-rivals-chase.png', chase(f, 14, 5), 'Leaving Hope: high chase view'); }
          if (passShots < 2 && i > 120 * 8 && i % 120 === 0 && near.some(a => a.kind === 'rival' && a.aheadM > 10 && a.aheadM < 50)) {
            passShots++; shoot(f, `${String(5 + passShots).padStart(2, '0')}-rival-ahead-driver.png`, 'driver', 'A rival ahead, from the driver\'s seat');
          }
          if (!shotOncoming && near.some(a => a.kind === 'civilian' && a.oncoming && a.aheadM > 25 && a.aheadM < 110)) {
            shotOncoming = true;
            shoot(f, '08-oncoming-driver.png', 'driver', 'Oncoming traffic in the other lane, driver\'s eye');
            shoot(f, '09-oncoming-chase.png', chase(f), 'Oncoming traffic on the other side of the centre line, chase view');
          }
        }
        log({ phase: 'start', maxCiviliansSameWay: civilians.ahead, maxCiviliansOncoming: civilians.oncoming, km: f.campaign.progressM / 1000, rivalsSeenWithin150m: rivalsSeen.size, oncomingSamples: oncomingSeen, oncomingOnOurSide, sameWaySamples: sameWaySeen, impacts: f.physics.impactCount, budgetMisses: f.budgetMisses() });
        expect(rivalsSeen.size).toBeGreaterThan(2);
        expect(oncomingSeen).toBeGreaterThan(0);
        expect(oncomingOnOurSide).toBe(0);
        expect(f.physics.impactCount).toBe(0);
      } finally { f.dispose(); }
    }

    // 2. Yale: the first place checkpoint of the stage.
    if (!process.env.TCR_LEG_ONLY_START) {
      const yale = metadata.placeCheckpoints![0]!;
      expect(yale.name).toBe('Yale');
      const f = await session(yale.startM - 700, 0x3d2026);
      try {
        let shot = false;
        for (let i = 0; i < 120 * 60 && f.campaign.progressM < yale.startM + 300; i++) {
          await f.step(f.drive(ourLane(f.campaign.progressM), 22));
          if (i % 60 === 0) checkOnRoad(f);
          if (!shot && f.events.some(e => e.id === 'place-yale')) {
            shot = true;
            shoot(f, '10-yale-checkpoint-driver.png', 'driver', 'Checkpoint: Yale, driver\'s eye');
            shoot(f, '11-yale-checkpoint-chase.png', chase(f), 'Checkpoint: Yale, chase view');
            shoot(f, '12-yale-checkpoint-overhead.png', overhead(f, 120), 'Yale from 120 m above');
          }
        }
        log({ phase: 'yale', events: f.events.map(e => `${e.kind}:${e.id}@${Math.round(e.progressM)}`), impacts: f.physics.impactCount });
        expect(f.events.filter(e => e.id === 'place-yale')).toHaveLength(1);
        expect(f.events.find(e => e.id === 'place-yale')!.kind).toBe('place');
        expect(f.campaign.checkpointM).toBeGreaterThanOrEqual(yale.startM);
      } finally { f.dispose(); }
    }

    // 3. Cache Creek: cross the finish at the Highway 97 junction and come to rest past it.
    if (!process.env.TCR_LEG_ONLY_START) {
      const f = await session(HopePreviewFinish.forLeg(route, leg)!.line - 1500, 0x4e2026);
      try {
        for (let i = 0; i < 120 * 180 && !f.finished() && f.campaign.status !== 'restart-required'; i++) {
          await f.step(f.drive(ourLane(f.campaign.progressM), 22));
          if (i % 60 === 0) checkOnRoad(f);
          if (f.campaign.status === 'finale' && !shots.some(s => s.file.startsWith('13'))) {
            shoot(f, '13-cache-creek-finish-driver.png', 'driver', 'Finish line at Cache Creek, driver\'s eye');
            shoot(f, '14-cache-creek-finish-chase.png', chase(f), 'Finish line at Cache Creek, chase view');
          }
        }
        shoot(f, '15-cache-creek-stopped-chase.png', chase(f, 12, 4), 'Stopped past the Cache Creek line');
        const result = stage.result(f.campaign, f.finish.line);
        log({ phase: 'finish', status: f.campaign.status, rank: f.campaign.finishRank, time: f.campaign.finishTimeS, events: f.events.length, result, overall: stage.overallText(f.campaign, f.finish.line) });
        expect(f.campaign.status).toBe('finished');
        expect(result?.legId).toBe(leg.id);
        expect(f.finish.result(f.campaign)).toMatch(/Cache Creek/);
      } finally { f.dispose(); }
    }
    writeFileSync(join(out, 'shots.json'), JSON.stringify(shots, null, 2) + '\n');
    log({ offRoadSamples: offRoad.length });
    expect(offRoad).toEqual([]);
    for (const visual of visuals.values()) visual.dispose();
    world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 3_600_000);

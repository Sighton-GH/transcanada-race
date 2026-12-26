/**
 * Opt-in live run of the refuelling truck (G28, D40) on the streamed Hope route with every road actor the game
 * runs (rivals held back, civilian traffic on both carriageways). A scripted test driver calls the truck with the
 * Support key's request and slows to let it pull up; then the autopilot, low on fuel, calls it by itself. The
 * truck, the service and the car are stepped as TransCanadaGame.step does (src/app/support-truck.ts). Pictures
 * come from the software rasteriser.
 *
 *   TCR_LIVE_SERVICE=assets/geodata/hope-drive/world TCR_LIVE_OUT=artifacts/temp/live-service \
 *   npx vitest run tests/live-service.test.ts --silent=false
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createWorldActors, WorldActorManager } from '../src/ai/world-actors';
import { Autopilot } from '../src/ai/autopilot';
import { FuelStop } from '../src/app/fuel-stop';
import { advanceSupportTruck, supportTruckHud } from '../src/app/support-truck';
import { SupportTruckVisual } from '../src/render/support-truck';
import { PhysicsWorld } from '../src/app/physics-world';
import { stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCampaign, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import { createCarVisual, type CarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { createRoadVehicleVisual } from '../src/render/road-vehicles';
import { createVehicleState, getVehicleDefinition, requestService, SUPPORT_TRUCK, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleInput, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { nullScene, nullWorld } from './support/null-scene';
import { chaseCamera, encodePng, prepareCardTextures, rasterScene, type RasterCamera } from './support/scene-raster';

const folder = process.env.TCR_LIVE_SERVICE;
const out = process.env.TCR_LIVE_OUT ?? 'artifacts/temp/live-service';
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

it.skipIf(!folder)('G28 live: the refuelling truck refuels the player and the autopilot on the move among traffic on the streamed Hope route', async () => {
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
    const visuals = new Map<string, CarVisual>(), truckVisual = new SupportTruckVisual(scene);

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
        // As the game: the truck sees the same road users the autopilot does.
        const truck = advanceSupportTruck(vehicle, route, p.chainage, p.lateral, obstacles(), dt);
        physics.step(input, { grip, gradeRad: Math.atan(p.sample.grade), service: service ? (vehicle.service.mode === 'mobile' ? truck : { partnerPresent: atStation, resource: vehicle.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation }) : undefined });
        coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, dt);
        const q = route.project(vehicle.position.x, vehicle.position.z, campaign.progressM, 350);
        const message = fuelStop.update(vehicle, q, dt); if (message) log({ fuelStop: message });
        const ox = vehicle.position.x - physics.origin.x, oz = vehicle.position.z - physics.origin.z;
        if (Math.hypot(ox, oz) > 2048) physics.rebase({ x: Math.round(ox / 256) * 256, y: 0, z: Math.round(oz / 256) * 256 });
        // As the game: the road strip disambiguates turns and nearby carriageways.
        stepCampaign(campaign, dt, { progressM: world.roadChainageAt(vehicle.position, q.chainage) ?? q.chainage, speedMps: vehicle.speedMps, distanceDeltaM: vehicle.distanceM - lastDistance, damage: vehicle.damage.structure,
          energyFraction: vehicle.fuelL / model.fuelCapacityL, onRoad: true, serviceActive: service, nearbyPursuers: manager.nearbyPursuers, raceIncident: manager.observedRaceIncident, failingToStop: manager.failingToStop },
        { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
        lastDistance = vehicle.distanceM;
        coordinator.synchronizeFar(campaign.rivals);
        if (vehicle.destroyed || physics.belowStreamedFloor(vehicle.position.y) || q.distance > q.sample.width / 2 + 6) throw new Error(`Test driver lost the road at ${q.chainage.toFixed(0)} m`);
      };
      /** Other road users as the route followers see them (PhysicalAgentCoordinator.obstacles). */
      function obstacles(): RouteFollowerObstacle[] {
        return [...coordinator.states].filter(([id]) => campaign.worldActors?.ground.some(a => a.id === id) || campaign.rivals.some(r => r.id === id)).map(([id, state]) => {
          const d = getVehicleDefinition(state.definitionId), pr = project(state, coordinator.getPhysicalProgress(id));
          return { id, progressM: pr.chainage, laneOffsetM: pr.lateral, direction: Math.cos(state.heading - pr.sample.heading) < 0 ? -1 : 1, speedMps: Math.max(0, state.speedMps), lengthM: d.lengthM, widthM: d.widthM };
        });
      }
      /** Test driver: hold a lateral offset and speed, braking for anything ahead in the lane. */
      const drive = (laneOffsetM: number, targetSpeedMps: number, stopM?: number): VehicleInput => {
        const p = campaign.progressM, c = crossSection(route.sample(p).width);
        return routeFollowingControl(vehicle, route, { progressM: p, laneOffsetM, targetSpeedMps: Math.min(targetSpeedMps, limits[Math.floor(p)]!), endM: route.length, grip: 1, obstacles: obstacles(), stopM, headwayS: 1.2, laneLimitsM: [c.leftEdgeM + 1.1, c.pavedRightM - 1.1] }).input;
      };
      const dispose = () => { manager.reset(); coordinator.clear(campaign.rivals); pilot.dispose(); physics.dispose(); };
      return { vehicle, physics, campaign, coordinator, manager, step, drive, obstacles, dispose, model, budgetMisses: () => budgetMisses };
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
      truckVisual.update(f.vehicle, { x: 0, y: 0, z: 0 }, f.campaign.elapsedS, false);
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
    const overhead = (f: Session, upM = 70) => ({ eye: { x: f.vehicle.position.x, y: f.vehicle.position.y + upM, z: f.vehicle.position.z }, heading: f.vehicle.heading, pitch: -1.5, fovDeg: 70 });

    const truckShots = (f: Session, tag: string) => {
      const v = f.vehicle.position, h = f.vehicle.heading, t = f.vehicle.service.truck;
      shoot(f, `${tag}-behind.png`, chaseCamera(v, h, 16, 5.5, -.2), `${tag}: behind and above the car`, { phase: f.vehicle.service.phase, hud: supportTruckHud(f.vehicle, f.vehicle.fuelL / f.model.fuelCapacityL), truck: t ? { gapM: +t.gapM.toFixed(1), lateralM: +t.lateralM.toFixed(1), kmh: Math.round(t.speedMps * 3.6), boom: +t.boom.toFixed(2) } : null, fuelL: +f.vehicle.fuelL.toFixed(1) });
      shoot(f, `${tag}-ahead.png`, { eye: { x: v.x + Math.sin(h) * 18 - Math.cos(h) * 4, y: v.y + 3.2, z: v.z + Math.cos(h) * 18 + Math.sin(h) * 4 }, heading: h + Math.PI + .15, pitch: -.1, fovDeg: 62 }, `${tag}: from ahead, looking back`);
    };

    // 1. The player: low on fuel at 160 km/h, calls the truck, slows to let it pull up, refuels on the move.
    {
      const f = await session(30000, 0x51e2026);
      try {
        f.vehicle.fuelL = f.model.fuelCapacityL * .12;
        const lane = () => crossSection(route.sample(f.campaign.progressM).width).laneCentresM[0]!;
        let called = -1, shotJoin = false, shotLink = false, shotFlow = false, completeAt = -1, maxTruckSpeed = 0;
        const hud = new Set<string>();
        for (let i = 0; i < 120 * 200; i++) {
          const t = i * dt;
          if (called < 0 && t > 5) { expect(requestService(f.vehicle, 'mobile')).toBe(true); called = t; }
          // Held at 160 km/h for 6 s after the call (the truck cannot reach the car), then down to the HUD's speed.
          const speed = completeAt >= 0 ? 40 : called >= 0 && t > called + 6 ? SUPPORT_TRUCK.adviseSpeedMps : 160 / 3.6;
          await f.step(f.drive(lane(), speed));
          const truck = f.vehicle.service.truck, line = supportTruckHud(f.vehicle, f.vehicle.fuelL / f.model.fuelCapacityL);
          if (line) hud.add(line.replace(/\d+ M/, 'N M').replace(/\d+%/, 'N%'));
          if (truck) maxTruckSpeed = Math.max(maxTruckSpeed, truck.speedMps);
          if (!shotJoin && truck && truck.gapM > -45 && truck.gapM < -25) { shotJoin = true; truckShots(f, '01-truck-closing-in'); }
          if (!shotLink && f.vehicle.service.phase === 'connecting' && f.vehicle.service.phaseTimeS > 1.2) { shotLink = true; truckShots(f, '02-truck-hose-reaching'); }
          if (!shotFlow && f.vehicle.service.phase === 'transferring' && f.vehicle.service.deliveredL > 30) { shotFlow = true; truckShots(f, '03-truck-refuelling'); shoot(f, '03-truck-refuelling-overhead.png', overhead(f, 30), 'Refuelling on the move, from 30 m above'); }
          if (completeAt < 0 && f.vehicle.service.phase === 'complete') { completeAt = t; truckShots(f, '04-truck-done'); }
          if (completeAt >= 0 && t > completeAt + 12) { truckShots(f, '05-truck-dropping-back'); break; }
        }
        log({ phase: 'player', called, completeAt, fuelL: f.vehicle.fuelL, deliveredL: f.vehicle.service.deliveredL, hud: [...hud], maxTruckKmh: Math.round(maxTruckSpeed * 3.6), impacts: f.physics.impactCount, km: f.campaign.progressM / 1000 });
        expect(completeAt).toBeGreaterThan(0);
        expect(f.vehicle.fuelL / f.model.fuelCapacityL).toBeGreaterThan(.98);
        expect(hud).toContain(`TRUCK · SLOW TO ${Math.round(SUPPORT_TRUCK.adviseSpeedMps * 3.6)} KM/H`);
        expect([...hud].some(line => line.startsWith('TRUCK · FUEL'))).toBe(true);
        expect(maxTruckSpeed).toBeLessThanOrEqual(SUPPORT_TRUCK.topSpeedMps + 1e-6);
        expect(f.physics.impactCount).toBe(0);
      } finally { f.dispose(); }
    }

    // 2. The autopilot: low on fuel between stops, it calls the truck by itself and keeps going.
    {
      const f = await session(70000, 0xa070de);
      try {
        f.vehicle.fuelL = f.model.fuelCapacityL * .1;
        f.campaign.worldActors!.nextDispatchS = 1e9; // no patrol in this run
        const pilot = new Autopilot(), stations = stationsForRoute(route.id);
        let called = -1, completeAt = -1, stopped = false, shot = false, minLinkedKmh = Infinity;
        const notices: string[] = [];
        for (let i = 0; i < 120 * 240; i++) {
          const t = i * dt;
          const drive = pilot.step(f.vehicle, route, { progressM: f.campaign.progressM, endM: route.length, elapsedS: f.campaign.elapsedS, grip: 1, obstacles: f.obstacles(), divided: true, stations, supportTruck: true });
          if (drive.notice) notices.push(drive.notice);
          if (drive.pit === 'stopped') stopped = true;
          if (drive.serviceRequest && requestService(f.vehicle, drive.serviceRequest) && called < 0) called = t;
          await f.step(drive.input);
          if (f.vehicle.service.phase === 'transferring') minLinkedKmh = Math.min(minLinkedKmh, f.vehicle.speedMps * 3.6);
          if (!shot && f.vehicle.service.phase === 'transferring' && f.vehicle.service.deliveredL > 25) { shot = true; truckShots(f, '10-autopilot-refuelling'); }
          if (completeAt < 0 && f.vehicle.service.phase === 'complete') completeAt = t;
          if (completeAt >= 0 && t > completeAt + 15) { truckShots(f, '11-autopilot-back-to-pace'); break; }
        }
        log({ phase: 'autopilot', called, completeAt, stopped, minLinkedKmh: Math.round(minLinkedKmh), fuelL: f.vehicle.fuelL, kmh: Math.round(f.vehicle.speedMps * 3.6), notices, impacts: f.physics.impactCount, km: f.campaign.progressM / 1000 });
        expect(called).toBeGreaterThanOrEqual(0); expect(completeAt).toBeGreaterThan(called);
        expect(stopped).toBe(false); expect(f.vehicle.fuelL / f.model.fuelCapacityL).toBeGreaterThan(.97);
        expect(f.physics.impactCount).toBe(0);
      } finally { f.dispose(); }
    }
    writeFileSync(join(out, 'shots.json'), JSON.stringify(shots, null, 2) + '\n');
    truckVisual.dispose();
    for (const visual of visuals.values()) visual.dispose();
    world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 3_600_000);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCampaign, drainCheckpointEvents, restoreCheckpoint, stepCampaign, weatherGrip } from '../src/race';
import { decodeSave, encodeSave } from '../src/storage/save';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { consumedEnergyMj } from '../src/vehicles/energy';
import { loadWorld } from '../src/world/load-world';
import { HOPE_SOURCE_SHA256, parseNationalManifest } from '../src/world/national-data';
import { buildRoadChainageSampler } from '../src/world/road-chainage';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { HOPE_COLLISION_CAP_M as cap, HOPE_SCORING_CHAINAGE_M as line, type WorldRoute } from '../src/world/route';

const folder = process.env.TCR_HOPE_THROUGH_DRIVE;
const checkpoints = [25000, 50000, 75000, 100000, 125000, 150000];
const model = getVehicleDefinition('atlas-v16');

// Test driver only. Anticipate abrupt changes of grade in the estimated profile.
// Only steering, throttle and brake inputs are sent to the unmodified car.
function driver(route: WorldRoute) {
  const limits = new Uint8Array(Math.ceil(route.length) + 1).fill(22);
  let lastGrade = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    const grade = (b.y - a.y) / (b.chainage - a.chainage);
    const change = Math.abs(grade - lastGrade);
    lastGrade = grade;
    if (change < .035) continue;
    const speed = change > .1 ? 7 : 12;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 10); m++) {
      limits[m] = Math.min(limits[m]!, speed);
    }
  }
  return (vehicle: VehicleState, station: number, grip: number) => {
    // Two successive right-angle bends use a shorter steering horizon.
    const tight = station > 24665 && station < 24735;
    const targetSpeedMps = station > 24570 && station < 24740 ? 4 : station > line - 150 ? 9 : limits[Math.floor(station)]!;
    const { input } = routeFollowingControl(vehicle, route, {
      progressM: station, laneOffsetM: 0, targetSpeedMps, endM: cap, grip,
    });
    if (tight) {
      const point = route.sample(station + 5);
      const dx = point.x - vehicle.position.x, dz = point.z - vehicle.position.z;
      const right = dx * Math.cos(vehicle.heading) - dz * Math.sin(vehicle.heading);
      const curvature = 2 * right / Math.max(4, dx * dx + dz * dz);
      input.steer = Math.max(-1, Math.min(1, Math.atan(model.wheelbaseM * curvature) / model.maxSteerRad));
    }
    return input;
  };
}

// Opt-in, unattended free drive. No render timing, human driving, live AI or
// browser storage claims. The real streaming coordinator owns all colliders.
it.skipIf(!folder)('G02/G03/G06/G12/G22/G24 streams Horseshoe Bay to the Hope runout in one drive', async () => {
  const fetched: string[] = [];
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    if (path.endsWith('.bin')) fetched.push(path.slice(1));
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const finish = HopePreviewFinish.create(route, !chapterIndex);
  if (!finish) throw new Error('Expected the development Hope preview with a validated finish');
  const index = chapterIndex ?? parseNationalManifest(await (await fetcher('/world/stream-pilot/manifest.json')).json());
  expect(index.candidateContentSha256).toBe(HOPE_SOURCE_SHA256);
  expect(route.length).toBe(cap);
  expect(route.points[0]!.chainage).toBe(0);
  expect(route.data.nationalChainageOffsetMetres ?? 0).toBe(0);
  expect(route.endsAtHope).toBe(true);
  expect(route.fullRouteComplete).toBe(false);
  expect(route.length - line).toBe(90);
  expect(index.tiles.at(-1)!.endChainage).toBe(cap);
  const metadata = { id: route.id, hash: manifest.route.sha256, lengthM: cap, availableLengthM: cap,
    complete: false, progressIsContinuous: true, region: 'Coastal British Columbia' };
  const campaign = createCampaign({ carId: model.id, mode: 'free-drive', initialWeather: 'clear', seed: 0xaca2026 });
  campaign.traffic.density = 0;
  const road = buildRoadGeometry(route);
  const chainageAt = buildRoadChainageSampler({
    positions: Float32Array.from(road.positions), indices: Uint32Array.from(road.indices),
  }, road.samples.map(s => s.chainage));
  const start = route.sample(0), lane = Math.min(2.2, start.width * .23);
  const vehicle = createVehicleState(model, { x: start.x + lane * Math.cos(start.heading),
    y: start.y + ROAD_SURFACE_RISE_M + model.cogHeightM, z: start.z - lane * Math.sin(start.heading) });
  vehicle.heading = start.heading;
  const controls = driver(route);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  let pilot: WorldStreamingPilot | undefined;
  const surfaces = new Set<string>();
  const saved: number[] = [];
  const seams = index.tiles.slice(1).map(tile => tile.startChainage);
  const seamTicks = seams.map(() => 0);
  const actors = new Map<string, VehicleState>(), rivalIds = new Set<string>();
  let station = 0, ticks = 0, rebases = 0, arrived = false, crossingS = 0, peakDistance = 0, stepMs = 0;
  let seam = 0, minSeamWheels = 4, lastProgress = 0, lastAdvanceTick = 0;
  vi.stubGlobal('fetch', fetcher);
  try {
    pilot = await WorldStreamingPilot.install(route, metadata.hash, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind) {
        const key = id + '/' + kind;
        expect(surfaces.has(key)).toBe(false);
        surfaces.add(key);
        return () => { expect(surfaces.delete(key)).toBe(true); };
      },
    }, new AbortController().signal, undefined, 'handoff', chapterIndex, {});
    let projected = route.project(vehicle.position.x, vehicle.position.z, 0, 350);
    let required = '';
    while (!arrived && ticks < 120 * 6 * 3600) {
      const grip = weatherGrip(campaign.weather);
      const demand = hopePreviewPrefetch(route, { ...streamingDemand(vehicle, projected, grip, 4),
        actorSpans: [stoppingCollisionSpan(route, vehicle, projected, grip, 5)] });
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) {
        const result = await pilot.prepareCoverage(demand);
        expect(result.ready).toBe(true);
        // Three package surfaces per tile, plus runtime barriers, bridge structure and water.
        expect([...surfaces].filter(k => /\/(road|terrain|shoulder)$/.test(k)).length).toBe(result.requiredTileIds.length * 3);
        required = key;
      }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, grip, 1)]);
      const distance = vehicle.distanceM, energy = consumedEnergyMj(vehicle);
      const before = projected;
      const input = finish.beforeStep(campaign, vehicle, projected, grip, controls(vehicle, station, grip), actors);
      const stepStart = performance.now();
      physics.step(input, { grip, gradeRad: Math.atan(projected.sample.grade),
        ambientTemperatureC: campaign.weather.temperatureC, windForwardMps: campaign.weather.windMps * .3 });
      stepMs += performance.now() - stepStart;
      ticks++;
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, station, 350);
      station = projected.chainage;
      peakDistance = Math.max(peakDistance, projected.distance);
      if (vehicle.destroyed || physics.impactCount || physics.belowStreamedFloor(y) || projected.distance > projected.sample.width / 2) {
        throw new Error('Drive lost pavement or impacted a collider');
      }
      const dx = x - physics.origin.x, dz = z - physics.origin.z;
      if (Math.hypot(dx, dz) > 2048) {
        physics.rebase({ x: Math.round(dx / 256) * 256, y: 0, z: Math.round(dz / 256) * 256 });
        expect(Math.hypot(x - vehicle.position.x, z - vehicle.position.z)).toBeLessThan(.001);
        rebases++;
      }
      const wheels = Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length;
      if (seam < seams.length && Math.abs(station - seams[seam]!) <= 8) {
        minSeamWheels = Math.min(minSeamWheels, wheels);
        seamTicks[seam]!++;
      }
      if (seam < seams.length && station > seams[seam]! + 8) {
        expect(seamTicks[seam]).toBeGreaterThan(0);
        seam++;
        console.info(JSON.stringify({ seam, station, ticks, minSeamWheels, fuelL: vehicle.fuelL }));
      }
      const progressM = station >= line - 100 ? station : chainageAt(vehicle.position) ?? station;
      stepCampaign(campaign, dt, { progressM, speedMps: vehicle.speedMps,
        distanceDeltaM: vehicle.distanceM - distance, energyUsed: consumedEnergyMj(vehicle) - energy,
        energyFraction: vehicle.fuelL / model.fuelCapacityL, damage: vehicle.damage.structure, onRoad: true }, metadata);
      if (Math.abs(campaign.progressM - station) > 3) throw new Error('Campaign no longer tracks the physical vehicle');
      if (station > lastProgress + 1) { lastProgress = station; lastAdvanceTick = ticks; }
      if (ticks - lastAdvanceTick > 120 * 15) throw new Error('Vehicle stalled');
      if (campaign.checkpointEvents.length) {
        const events = drainCheckpointEvents(campaign);
        expect(events.map(e => e.id)).toEqual(['km-' + checkpoints[saved.length]! / 1000]);
        expect(campaign.checkpointM).toBe(checkpoints[saved.length]);
        expect(wheels).toBe(4);
        const identity = { datasetId: route.id, routeHash: metadata.hash };
        const text = await encodeSave({ ...identity, schemaVersion: 1, releaseId: 'development-v0.1', campaign,
          vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1' });
        const decoded = await decodeSave<VehicleState>(text, identity);
        expect(decoded.vehicle.position).toEqual(vehicle.position);
        expect(restoreCheckpoint(decoded.campaign, 1)).toMatchObject({
          checkpointM: campaign.checkpointM, progressM: campaign.progressM, elapsedS: campaign.elapsedS, paused: true,
        });
        saved.push(campaign.checkpointM);
        console.info(JSON.stringify({ checkpoint: events[0], station, ticks, wheels, encodedBytes: Buffer.byteLength(text) }));
      }
      arrived = finish.afterStep(campaign, vehicle, before, projected, rivalIds);
      if (!crossingS && campaign.validatedProgressM >= line) {
        expect(wheels).toBe(4);
        expect(campaign.status).toBe('finale');
        crossingS = campaign.elapsedS;
      }
      if (station > cap - 8) throw new Error('Insufficient stopping reserve');
    }
    const peakTiles = pilot.diagnostics(station).peakInstalledTiles;
    console.info(JSON.stringify({ dataset: route.id, hash: metadata.hash, station, saved, crossingS, reserveM: cap - station,
      elapsedS: campaign.elapsedS, ticks, rebases, peakDistance, peakTiles, minSeamWheels, seamTicks,
      impacts: physics.impactCount, fuelL: vehicle.fuelL, speedMps: vehicle.speedMps, arrived,
      physicsStepMs: +(stepMs / ticks).toFixed(4), treeColliders: physics.trees.stats }));
    expect(fetched).toEqual(index.tiles.map(tile => tile.path));
    expect(seam).toBe(seams.length);
    expect(minSeamWheels).toBe(4);
    expect(peakTiles).toBe(2);
    expect(rebases).toBeGreaterThan(0);
    expect(saved).toEqual(checkpoints);
    expect(campaign.elapsedS).toBeCloseTo(dt * ticks, 5);
    expect(crossingS).toBeGreaterThan(0);
    expect(station).toBeGreaterThan(line);
    expect(arrived).toBe(true);
    expect(campaign.status).toBe('coverage-end');
    expect(finish.result(campaign)).toContain('Hope');
    expect(Math.abs(vehicle.speedMps)).toBeLessThan(.15);
  } catch (error) {
    console.error(JSON.stringify({ station, ticks, saved, progressM: campaign.progressM, impacts: physics.impactCount,
      speedMps: vehicle.speedMps, peakDistance, fuelL: vehicle.fuelL, seam, minSeamWheels }));
    throw error;
  } finally {
    try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(surfaces.size).toBe(0);
}, 45 * 60_000);

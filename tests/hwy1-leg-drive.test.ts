import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { parseNationalManifest } from '../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { ROADSIDE_M } from '../src/world/carriageway';
import { tunnelSpanAt, tunnelSpans } from '../src/world/tunnel-lining';

// Opt-in through-drive of one Highway 1 development leg beyond Hope (scripts/hwy1/build-leg.mjs),
// e.g. TCR_HWY1_LEG_DRIVE=assets/geodata/hwy1-hope-cache-creek/world. Same rules as the Hope
// drive: the real streaming coordinator owns every collider, the unmodified car only receives
// steering, throttle and brake, and any impact, fall or departure from the pavement fails.
const folder = process.env.TCR_HWY1_LEG_DRIVE;
/** Optional debugging trace of the car's height over the road between two chainages (TCR_HWY1_LEG_TRACE=from,to). */
const trace = process.env.TCR_HWY1_LEG_TRACE?.split(',').map(Number);
const model = getVehicleDefinition('atlas-v16');

/** Test driver: route following plus anticipation of abrupt grade changes in the estimated profile. */
function driver(route: WorldRoute) {
  const limits = new Uint8Array(Math.ceil(route.length) + 1).fill(24);
  let lastGrade = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    const grade = (b.y - a.y) / (b.chainage - a.chainage), change = Math.abs(grade - lastGrade);
    lastGrade = grade;
    if (change < .035) continue;
    const speed = change > .1 ? 7 : 12;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 10); m++) limits[m] = Math.min(limits[m]!, speed);
  }
  return (vehicle: VehicleState, station: number, grip: number) => routeFollowingControl(vehicle, route, {
    progressM: station, laneOffsetM: 0, targetSpeedMps: limits[Math.floor(station)]!, endM: route.length, stopM: route.length - 30, grip,
  }).input;
}

it.skipIf(!folder)('G02/G03/G06/G19 streams a Highway 1 leg beyond Hope end to end without impacts', async () => {
  const fetched: string[] = [];
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    if (path.endsWith('.bin')) fetched.push(path.slice(1));
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  const { route, manifest, chapterIndex } = await loadWorld(fetcher);
  expect(chapterIndex).toBeUndefined();
  expect(route.id).toMatch(/^hwy1-[a-z-]+-dev-v1$/);
  expect(route.fullRouteComplete).toBe(false);
  expect(route.data.nationalChainageOffsetMetres).toBeGreaterThan(171000);
  const index = parseNationalManifest(await (await fetcher('/world/stream-pilot/manifest.json')).json());
  expect(index.tiles.at(-1)!.endChainage).toBe(route.length);
  // The leg mesh starts at chainage 0, so the car starts with its whole wheelbase on it.
  const start = route.sample(15), lane = Math.min(2.2, start.width * .23);
  const vehicle = createVehicleState(model, { x: start.x + lane * Math.cos(start.heading),
    y: start.y + ROAD_SURFACE_RISE_M + model.cogHeightM, z: start.z - lane * Math.sin(start.heading) });
  vehicle.heading = start.heading;
  const controls = driver(route);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  let pilot: WorldStreamingPilot | undefined;
  const surfaces = new Set<string>();
  const seams = index.tiles.slice(1).map(tile => tile.startChainage);
  let station = 0, ticks = 0, rebases = 0, peakDistance = 0, seam = 0, minSeamWheels = 4, lastProgress = 0, lastAdvanceTick = 0, minFuelL = vehicle.fuelL, stepMs = 0;
  vi.stubGlobal('fetch', fetcher);
  try {
    pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind) {
        const key = id + '/' + kind;
        expect(surfaces.has(key)).toBe(false);
        surfaces.add(key);
        return () => { expect(surfaces.delete(key)).toBe(true); };
      },
    }, new AbortController().signal, undefined, 'handoff', undefined, {});
    let projected = route.project(vehicle.position.x, vehicle.position.z, 15, 350);
    const tunnels = tunnelSpans(route);
    let required = '';
    const grip = 1;
    while (ticks < 120 * 8 * 3600) {
      const demand = hopePreviewPrefetch(route, { ...streamingDemand(vehicle, projected, grip, 4),
        actorSpans: [stoppingCollisionSpan(route, vehicle, projected, grip, 5)] });
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) {
        const result = await pilot.prepareCoverage(demand);
        expect(result.ready).toBe(true);
        required = key;
      }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, grip, 1)]);
      const stepStart = performance.now();
      // As the game does (src/app/game.ts): inside a lined tunnel the car is not lifted onto the hillside over it.
      const inTunnel = projected.distance <= projected.sample.width / 2 + ROADSIDE_M && !!tunnelSpanAt(tunnels, projected.chainage);
      physics.step(controls(vehicle, station, grip), { grip, gradeRad: Math.atan(projected.sample.grade), ambientTemperatureC: 15, windForwardMps: 0 }, dt, inTunnel);
      stepMs += performance.now() - stepStart;
      ticks++;
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, station, 350);
      station = projected.chainage;
      peakDistance = Math.max(peakDistance, projected.distance);
      minFuelL = Math.min(minFuelL, vehicle.fuelL);
      if (trace && station >= trace[0] && station <= trace[1] && ticks % 30 === 0) console.error(JSON.stringify({ c: +station.toFixed(1), dy: +(y - projected.sample.y).toFixed(2), lat: +projected.lateral.toFixed(2), v: +vehicle.speedMps.toFixed(1), s: projected.sample.structure }));
      if (vehicle.destroyed || physics.impactCount || physics.belowStreamedFloor(y) || projected.distance > projected.sample.width / 2) {
        if (process.env.TCR_HWY1_LEG_DEBUG) console.error(JSON.stringify({ lastImpact: physics.lastImpact, distance: projected.distance, width: projected.sample.width, y, roadY: projected.sample.y, destroyed: vehicle.destroyed, below: physics.belowStreamedFloor(y) }));
        throw new Error('Drive lost pavement or impacted a collider');
      }
      const dx = x - physics.origin.x, dz = z - physics.origin.z;
      if (Math.hypot(dx, dz) > 2048) {
        physics.rebase({ x: Math.round(dx / 256) * 256, y: 0, z: Math.round(dz / 256) * 256 });
        rebases++;
      }
      const wheels = Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length;
      if (seam < seams.length && Math.abs(station - seams[seam]!) <= 8) minSeamWheels = Math.min(minSeamWheels, wheels);
      if (seam < seams.length && station > seams[seam]! + 8) {
        seam++;
        if (seam % 10 === 0) console.info(JSON.stringify({ seam, station: Math.round(station), minutes: +(ticks * dt / 60).toFixed(1), fuelL: +vehicle.fuelL.toFixed(1) }));
      }
      if (station > lastProgress + 1) { lastProgress = station; lastAdvanceTick = ticks; }
      if (ticks - lastAdvanceTick > 120 * 15) throw new Error('Vehicle stalled');
      if (station > route.length - 40 && Math.abs(vehicle.speedMps) < .15) break;
    }
    const peakTiles = pilot.diagnostics(station).peakInstalledTiles;
    console.info(JSON.stringify({ dataset: route.id, station, lengthM: route.length, minutes: ticks * dt / 60, rebases, peakDistance, peakTiles, minSeamWheels, impacts: physics.impactCount, minFuelL, physicsStepMs: +(stepMs / ticks).toFixed(4), treeColliders: physics.trees.stats }));
    expect(fetched).toEqual(index.tiles.map(tile => tile.path));
    expect(seam).toBe(seams.length);
    expect(minSeamWheels).toBe(4);
    expect(physics.impactCount).toBe(0);
    expect(station).toBeGreaterThan(route.length - 40);
  } catch (error) {
    console.error(JSON.stringify({ station, ticks, impacts: physics.impactCount, speedMps: vehicle.speedMps, peakDistance, fuelL: vehicle.fuelL, seam, minSeamWheels }));
    throw error;
  } finally {
    try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(surfaces.size).toBe(0);
}, 60 * 60_000);

import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { TerrainGrid } from '../src/world/terrain';
import type { TerrainPackage } from '../src/world/terrain';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, WorldManifest } from '../src/world/route';
import { createVehicleState, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';

const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
const routeBytes = readFileSync(`public${manifest.route.url}`);
const route = new WorldRoute(JSON.parse(routeBytes.toString('utf8')) as RoutePackage);
const surface = buildRoadSurface(route);
const terrainBytes = readFileSync(`public${manifest.terrain!.url}`);
const terrain = new TerrainGrid(JSON.parse(terrainBytes.toString('utf8')) as TerrainPackage);
const land = buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface;
const hashBytes = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

const measurements: Record<string, unknown>[] = [];

describe('packaged development excerpt collision traversal — not full Canada or visual acceptance', () => {
  it.each(VEHICLES)('drives the shared production road triangles with $id', async (definition) => {
    expect(hashBytes(routeBytes)).toBe(manifest.route.sha256);
    expect(hashBytes(terrainBytes)).toBe(manifest.terrain!.sha256);
    expect(route.length).toBeCloseTo(manifest.totalLength, 7);
    const start = route.sample(8);
    const state = createVehicleState(definition, { x: start.x + Math.cos(start.heading) * 1.8,
      y: start.y + ROAD_SURFACE_RISE_M + definition.cogHeightM, z: start.z - Math.sin(start.heading) * 1.8 });
    state.heading = start.heading;
    const world = await PhysicsWorld.create(surface, land, state);
    let progressM = 8, ticks = 0, peakLaneErrorM = 0, minimumEdgeMarginM = Infinity;
    let maxAirborneS = 0, airborneS = 0, maxGrade = 0, issue: string | null = null;
    const originShifts: Record<string, unknown>[] = [];
    const startingEnergy = state.batteryKwh, startingFuel = state.fuelL, startTime = performance.now();
    try {
      while (ticks < 120 * 650 && progressM < route.length - 4) {
        const control = routeFollowingControl(state, route, { progressM, laneOffsetM: 1.8, targetSpeedMps: 33.333333, endM: route.length, grip: 1 });
        world.step(control.input); ticks++;
        // Same production origin policy as TransCanadaGame: global route/saved pose stay fixed.
        const local = world.body.translation();
        if (Math.hypot(local.x, local.z) > 2048) {
          const before = structuredClone(state);
          const delta = { x: Math.round(local.x / 256) * 256, y: 0, z: Math.round(local.z / 256) * 256 };
          world.rebase(delta);
          const positionErrorM = Math.hypot(state.position.x - before.position.x, state.position.y - before.position.y, state.position.z - before.position.z);
          const resourcesPreserved = state.fuelL === before.fuelL && state.batteryKwh === before.batteryKwh && state.nitro === before.nitro && state.distanceM === before.distanceM;
          originShifts.push({ tick: ticks, delta, origin: { ...world.origin }, positionErrorM, resourcesPreserved, elapsedPreserved: state.elapsedS === before.elapsedS,
            wheelContactsPreserved: Object.values(state.wheels).every((wheel, i) => wheel.grounded === Object.values(before.wheels)[i]!.grounded) });
          expect(positionErrorM).toBeLessThan(.001); expect(resourcesPreserved).toBe(true); expect(state.elapsedS).toBe(before.elapsedS);
        }
        const projection = route.project(state.position.x, state.position.z, progressM, 100);
        progressM = projection.chainage; maxGrade = Math.max(maxGrade, Math.abs(projection.sample.grade));
        const laneError = Math.abs(projection.lateral - 1.8);
        const edgeMargin = projection.sample.width / 2 - Math.abs(projection.lateral) - definition.widthM / 2;
        peakLaneErrorM = Math.max(peakLaneErrorM, laneError); minimumEdgeMarginM = Math.min(minimumEdgeMarginM, edgeMargin);
        airborneS = Object.values(state.wheels).some(wheel => wheel.grounded) ? 0 : airborneS + VEHICLE_FIXED_DT;
        maxAirborneS = Math.max(maxAirborneS, airborneS);
        if (state.destroyed) { issue = `Destroyed at ${progressM.toFixed(2)} m`; break; }
        if (state.position.y < projection.sample.y - 3) { issue = `Fell below road at ${progressM.toFixed(2)} m`; break; }
        if (edgeMargin < -1) { issue = `Left road footprint at ${progressM.toFixed(2)} m`; break; }
      }
      if (!issue && progressM < route.length - 4) issue = `Traversal timed out at ${progressM.toFixed(2)} m`;
      const wallTimeMs = performance.now() - startTime;
      measurements.push({ definitionId: definition.id, dtS: VEHICLE_FIXED_DT, ticks, simulatedS: ticks * VEHICLE_FIXED_DT, wallTimeMs, startM: 8, finalProgressM: progressM, completedMeasuredSection: issue === null,
        issue, peakSpeedMps: state.peakSpeedMps, peakLaneErrorM, minimumEdgeMarginM, maxAirborneS, maxAbsoluteRoadGrade: maxGrade,
        driverTargetSpeedMps: 33.333333, grip: 1, originShifts, energyConsumedKwh: startingEnergy - state.batteryKwh, fuelConsumedL: startingFuel - state.fuelL, impactCount: world.impactCount, destroyed: state.destroyed, finalPosition: state.position });
      expect(issue, JSON.stringify({ progressM, ticks, peakLaneErrorM, minimumEdgeMarginM, maxAirborneS })).toBeNull();
      expect(progressM).toBeGreaterThan(route.length - 4);
      expect(minimumEdgeMarginM).toBeGreaterThan(-.2);
      expect(maxAirborneS).toBeLessThan(.75);
      expect(originShifts.length).toBeGreaterThanOrEqual(2);
      expect(startingEnergy - state.batteryKwh + startingFuel - state.fuelL).toBeGreaterThan(0);
    } finally { world.dispose(); }
  }, 120_000);
});

afterAll(() => {
  if (process.env.TCR_WRITE_ROAD_PHYSICS !== '1') return;
  const sourceHash = createHash('sha256');
  for (const name of ['src/app/physics-world.ts', 'src/ai/physical-agents.ts', 'src/world/road-surface.ts', 'src/world/terrain-surface.ts', 'src/world/ground-surface.ts', 'src/world/surface-sampler.ts', 'src/world/terrain.ts', 'src/world/route.ts', 'src/world/geodesy.ts', 'tests/packaged-road-physics.test.ts']) sourceHash.update(name).update(readFileSync(name));
  for (const name of readdirSync('src/vehicles').sort()) sourceHash.update(name).update(readFileSync(`src/vehicles/${name}`));
  writeFileSync('assets/vehicle-reference-data/packaged-road-physics.json', JSON.stringify({
    schemaVersion: 1, createdAt: new Date().toISOString(), baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sourceSha256: sourceHash.digest('hex'),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    scope: 'Actual Rapier traversal of the currently packaged 7.914 km development road excerpt using the same shared road and terrain triangles as the renderer plus production origin shifts. Measurement begins at8m and ends within4m of the far endpoint; spawn/finish boundaries are excluded. No scenery/render/GPU/civilian traffic.',
    acceptance: 'Development collision evidence only. Full-route G01/G02/G09 and graphics/visual gates remain unaccepted; datum/deck/width/source confidence is unchanged.',
    road: { id: route.id, routeSha256: manifest.route.sha256, terrainSha256: manifest.terrain!.sha256, terrainVertices: land.positions.length / 3, terrainTriangles: land.indices.length / 3, fullRouteComplete: route.fullRouteComplete, lengthM: route.length, vertices: surface.positions.length / 3, triangles: surface.indices.length / 3,
      positionBytesSha256: hashBytes(new Uint8Array(surface.positions.buffer)), indexBytesSha256: hashBytes(new Uint8Array(surface.indices.buffer)) }, measurements,
  }, null, 2) + '\n');
});

import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, WorldManifest } from '../src/world/route';
import { TerrainGrid } from '../src/world/terrain';
import type { TerrainPackage } from '../src/world/terrain';
import { createVehicleState, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';

const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
const surface = buildRoadSurface(route), land = buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface;
const measurements: Record<string, unknown>[] = [];

describe('actual packaged runtime start boundary — development collision evidence', () => {
  it.each(VEHICLES)('settles and launches $id from the runtime start pose', async definition => {
    const start = route.sample(0), offset = Math.min(2.2, start.width * .23);
    const state = createVehicleState(definition, { x: start.x + Math.cos(start.heading) * offset,
      y: start.y + ROAD_SURFACE_RISE_M + definition.cogHeightM, z: start.z - Math.sin(start.heading) * offset });
    state.heading = start.heading;
    const creationAt = performance.now();
    const world = await PhysicsWorld.create(surface, land, state);
    const worldCreationMs = performance.now() - creationAt, tickTimesMs: number[] = [];
    let progressM = 0;
    try {
      for (let i = 0; i < 120; i++) world.step({ throttle: 0, brake: 1, steer: 0 });
      const settledPosition = { ...state.position }, settledRotation = { ...state.rotation! };
      const initialContacts = Object.values(state.wheels).filter(wheel => wheel.grounded).length;
      const initialState = structuredClone(state);
      const firstControl = routeFollowingControl(state, route, { progressM, laneOffsetM: offset, targetSpeedMps: 25, endM: route.length });
      for (let i = 0; i < 1200; i++) {
        const control = routeFollowingControl(state, route, { progressM, laneOffsetM: offset, targetSpeedMps: 25, endM: route.length });
        const beforeTick = performance.now(); world.step(control.input); tickTimesMs.push(performance.now() - beforeTick); progressM = route.project(state.position.x, state.position.z, progressM, 100).chainage;
      }
      tickTimesMs.sort((a, b) => a - b);
      measurements.push({ worldCreationMs, medianTickMs: tickTimesMs[600], p95TickMs: tickTimesMs[1140], p99TickMs: tickTimesMs[1188], id: definition.id, dtS: VEHICLE_FIXED_DT, initialContacts, settledPosition, settledRotation, initialState, firstControl, finalProgressM: progressM,
        finalPosition: { ...state.position }, finalSpeedMps: state.speedMps, impactCount: world.impactCount, destroyed: state.destroyed });
      expect(initialContacts, definition.id).toBe(4);
      expect(progressM, definition.id).toBeGreaterThan(40);
      expect(state.destroyed, definition.id).toBe(false);
    } finally { world.dispose(); }
  }, 30_000);
});

afterAll(() => {
  if (process.env.TCR_WRITE_START_PHYSICS !== '1') return;
  const hash = (a: ArrayBufferLike) => createHash('sha256').update(new Uint8Array(a)).digest('hex');
  writeFileSync('assets/vehicle-reference-data/packaged-start-physics.json', JSON.stringify({ schemaVersion: 1, createdAt: new Date().toISOString(),
    scope: 'Actual current runtime spawn at route chainage0, one second braking then ten seconds shared route-following input; same packaged road and cut terrain triangles as renderer. No graphics or full release acceptance.',
    routeSha256: manifest.route.sha256, terrainSha256: manifest.terrain!.sha256, roadPositionSha256: hash(surface.positions.buffer), terrainPositionSha256: hash(land.positions.buffer),
    measurements }, null, 2) + '\n');
});

import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState } from '../src/vehicles';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, WorldManifest } from '../src/world/route';
import { TerrainGrid } from '../src/world/terrain';
import type { TerrainPackage } from '../src/world/terrain';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildTerrainGeometry } from '../src/world/terrain-surface';

// Audits actual rendered terrain triangles via Rapier's collider BVH, not a height proxy.
describe('source excerpt road/terrain surface clearance', () => {
  it('keeps the actual terrain triangles below all sampled usable road widths, including the starting grid', async () => {
    const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
    const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
    const grid = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
    const roadGeometry = buildRoadGeometry(route), requested = new Map<string, Record<string, number | string>>();
    const geometry = buildTerrainGeometry(grid, roadGeometry.samples, process.env.TCR_WRITE_CORRIDOR_REQUESTS === '1' ? { onRefinedVertex: point => {
      const key = `${point.x.toFixed(3)},${point.z.toFixed(3)}`;
      if (!requested.has(key)) { const geo = route.frame.toGlobal(point); requested.set(key, { key, x: point.x, z: point.z, lat: geo.lat, lon: geo.lon }); }
    } } : {});
    const land = { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) }, road = buildRoadSurface(route);
    if (process.env.TCR_WRITE_CORRIDOR_REQUESTS === '1') writeFileSync('assets/geodata/road-corridor-height-requests.json', JSON.stringify({ schemaVersion: 1, origin: route.data.origin, coordinateKey: 'x.toFixed(3),z.toFixed(3)',
      sourceRouteSha256: manifest.route.sha256, sourceTerrainSha256: manifest.terrain!.sha256, maxSpacingM: geometry.reconstruction.maxRefinedSpacingM, points: [...requested.values()] }) + '\n');
    const world = await PhysicsWorld.create(road, null, createVehicleState('atlas-v16', { x: 0, y: 5000, z: 0 }));
    const terrainCollider = world.addSurface(land);
    let maxPenetrationM = -Infinity, rays = 0, violations = 0;
    const worst: Record<string, unknown>[] = [];
    try {
      const probes = [...roadGeometry.samples.filter(p => p.chainage < 0)];
      for (let chainage = 0; chainage <= route.length; chainage += 4) probes.push(route.sample(chainage));
      for (const p of probes) for (const offset of [-p.width / 2 + .1, -1.8, 0, 1.8, p.width / 2 - .1]) {
        const x = p.x + Math.cos(p.heading) * offset, z = p.z - Math.sin(p.heading) * offset;
        const hit = terrainCollider.castRayAndGetNormal(new RAPIER.Ray({ x, y: p.y + 5000, z }, { x: 0, y: -1, z: 0 }), 10000, true);
        expect(hit).not.toBeNull(); if (!hit) continue;
        rays++; const terrainY = p.y + 5000 - hit.timeOfImpact, roadY = p.y + ROAD_SURFACE_RISE_M;
        const penetration = terrainY - roadY;
        if (penetration > -.2) violations++;
        if (penetration > maxPenetrationM) { maxPenetrationM = penetration; worst.push({ chainage: p.chainage, offset, x, z, roadY, terrainY, penetrationM: penetration }); if (worst.length > 10) worst.shift(); }
      }
      if (process.env.TCR_WRITE_TERRAIN_CLEARANCE === '1') {
        const hash = (buffer: ArrayBufferLike) => createHash('sha256').update(new Uint8Array(buffer)).digest('hex');
        writeFileSync('assets/vehicle-reference-data/terrain-road-clearance.json', JSON.stringify({ schemaVersion: 1, createdAt: new Date().toISOString(),
          scope: 'Actual source-excerpt rendered/collision terrain triangles sampled by collider BVH rays at4m along the road and5 lateral offsets; includes source-backed start approach; not complete visual/geographic acceptance.',
          source: { routeSha256: manifest.route.sha256, terrainSha256: manifest.terrain!.sha256, geometrySourceSha256: createHash('sha256').update(readFileSync('src/world/terrain-surface.ts')).digest('hex'), positionsSha256: hash(land.positions.buffer), indicesSha256: hash(land.indices.buffer) },
          reconstruction: geometry.reconstruction, rays, violations, maxPenetrationM, vertices: land.positions.length / 3, triangles: land.indices.length / 3, worst,
        }, null, 2) + '\n');
      }
      expect(violations, JSON.stringify({ maxPenetrationM, worst })).toBe(0);
    } finally { world.dispose(); }
  }, 30_000);
});

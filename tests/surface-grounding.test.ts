import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { SurfaceSampler, mergeSurfaces } from '../src/world/surface-sampler';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { buildRoadGeometry, buildRoadSurface } from '../src/world/road-surface';
import { TerrainGrid } from '../src/world/terrain';
import type { TerrainPackage } from '../src/world/terrain';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, WorldManifest } from '../src/world/route';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT } from '../src/vehicles';

const plane = { positions: new Float32Array([0, 0, 0, 8, 4, 0, 0, 0, 8, 8, 4, 8]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
describe('exact rendered-surface grounding', () => {
  it('uses barycentric height and the highest visible surface, with correct normal and empty coverage', () => {
    const upper = { positions: new Float32Array([2, 8, 2, 4, 8, 2, 2, 8, 4]), indices: new Uint32Array([0, 2, 1]) };
    const sampler = new SurfaceSampler([plane, upper], 4);
    expect(sampler.sampleHeight(1, 1)).toBeCloseTo(.5);
    expect(sampler.sampleHeight(3, 2.5)).toBe(8);
    expect(sampler.sample(1, 1)!.normal.y).toBeCloseTo(1 / Math.sqrt(1.25));
    expect(sampler.sampleHeight(-1, 0)).toBeUndefined(); expect(sampler.sampleHeight(NaN, 0)).toBeUndefined();
    const merged = mergeSurfaces([plane, upper]);
    expect(new SurfaceSampler([merged], 4).sampleHeight(3, 2.5)).toBe(8);
  });
  it('matches actual Rapier collisions at vegetation roots, shoulder edges and all service-pad corners', async () => {
    const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
    const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
    const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
    const geometry = buildGroundGeometry(terrain, buildRoadGeometry(route).samples), road = buildRoadSurface(route);
    const sampler = new SurfaceSampler([geometry.surface, road]);
    const world = await PhysicsWorld.create(road, geometry.surface, createVehicleState('atlas-v16', { x: -10000, y: 5000, z: -10000 }));
    const probes: { x: number; z: number; y: number }[] = []; let visibleShoulderProbes = 0;
    for (let i = 0; i < 400; i++) {
      const p = route.sample(i * route.length / 400), offset = (p.width / 2 + 12 + i % 5 * 30) * (i % 2 ? -1 : 1);
      probes.push({ x: p.x + Math.cos(p.heading) * offset, z: p.z - Math.sin(p.heading) * offset, y: p.y });
    }
    for (const chainage of [0, 2000, 4000, 6000]) {
      const p = route.sample(chainage), x = p.x + Math.cos(p.heading) * (p.width / 2 + 3), z = p.z - Math.sin(p.heading) * (p.width / 2 + 3);
      for (const cx of [-1.2, 1.2]) for (const cz of [-1.55, 1.55]) probes.push({ x: x + Math.cos(p.heading) * cx + Math.sin(p.heading) * cz,
        z: z - Math.sin(p.heading) * cx + Math.cos(p.heading) * cz, y: p.y });
      // The visible gravel is real collision geometry, even where cut terrain lies below it.
      const point = sampler.sample(x, z)!;
      expect(point.surfaceIndex).toBe(0);
      if (point.triangleIndex >= geometry.terrain.indices.length / 3) visibleShoulderProbes++;
    }
    for (let chainage = 0; chainage < route.length; chainage += 100) {
      const p = route.sample(chainage);
      for (const side of [-1, 1]) {
        const offset = side * (p.width / 2 + 2.5), x = p.x + Math.cos(p.heading) * offset, z = p.z - Math.sin(p.heading) * offset;
        probes.push({ x, z, y: p.y }); const point = sampler.sample(x, z)!;
        if (point.surfaceIndex === 0 && point.triangleIndex >= geometry.terrain.indices.length / 3) visibleShoulderProbes++;
      }
    }
    try {
      expect(visibleShoulderProbes).toBeGreaterThan(0);
      world.step(IDLE_INPUT);
      for (const p of probes) {
        const actual = world.world.castRayAndGetNormal(new RAPIER.Ray({ x: p.x, y: p.y + 1000, z: p.z }, { x: 0, y: -1, z: 0 }), 3000, true, undefined, undefined, undefined, world.body);
        expect(actual).not.toBeNull();
        const sampled = sampler.sampleHeight(p.x, p.z); expect(sampled).toBeDefined();
        expect(Math.abs(sampled! - (p.y + 1000 - actual!.timeOfImpact))).toBeLessThan(.002);
      }
    } finally { world.dispose(); }
  }, 30_000);
  it('rejects malformed meshes before creating an unbounded spatial index', () => {
    expect(() => new SurfaceSampler([{ positions: [NaN, 0, 0], indices: [0, 0, 0] }])).toThrow(/Nonfinite/);
    expect(() => new SurfaceSampler([{ positions: [0, 0, 0], indices: [0, 1, 0] }])).toThrow(/index/);
    expect(() => new SurfaceSampler([plane], 0)).toThrow(/cell size/);
  });
});

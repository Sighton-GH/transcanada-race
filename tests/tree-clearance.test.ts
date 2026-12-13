/**
 * Opt-in scan (G03/G06/G24): no solid tree trunk stands on or near the road.
 *
 * Streams every tile of each stage through the real installer, takes the trunks it hands to
 * the physics world and checks each one against that tile's actual road (with ramps and
 * crossroads) and shoulder surfaces, and the neighbouring tiles' surfaces: nothing paved or
 * graded as shoulder may lie within the trunk radius plus a margin, at any height the trunk
 * occupies. Also reports collider counts per stage.
 *
 *   TCR_TREE_CLEARANCE=assets/geodata/hope-drive/world,assets/geodata/hwy1-hope-cache-creek/world,assets/geodata/hwy1-cache-creek-kamloops/world \
 *   [TCR_TREE_CLEARANCE_OUT=artifacts/temp/tree-clearance.json] npx vitest run tests/tree-clearance.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { SolidTrunk } from '../src/app/tree-colliders';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../src/render/world';
import { loadWorld } from '../src/world/load-world';
import { parseNationalManifest } from '../src/world/national-data';
import { SurfaceSampler } from '../src/world/surface-sampler';
import type { Vec3 } from '../src/world/geodesy';

const folders = (process.env.TCR_TREE_CLEARANCE ?? '').split(',').filter(Boolean);
const out = process.env.TCR_TREE_CLEARANCE_OUT;
/** Clear distance required between a trunk's surface and any road or shoulder triangle, metres. */
const MARGIN_M = 1.5;
const RING = 12;

interface TileSurfaces { road: SurfaceSampler; shoulder: SurfaceSampler; anchor: Vec3 }

/** Smallest clear distance (up to `limit`) from the trunk surface to the sampler's triangles at the trunk's heights. */
function clearance(trunk: SolidTrunk, tiles: readonly TileSurfaces[], kind: 'road' | 'shoulder', limit: number): number {
  for (let d = 0; d <= limit; d += d < 2 ? .25 : .5) {
    const r = trunk.radiusM + d;
    for (let k = 0; k < (d === 0 && r === 0 ? 1 : RING); k++) {
      const a = 2 * Math.PI * k / RING, x = trunk.x + Math.cos(a) * r, z = trunk.z + Math.sin(a) * r;
      for (const tile of tiles) {
        const hit = tile[kind].sample(x - tile.anchor.x, z - tile.anchor.z, trunk.y - 1.5 - tile.anchor.y, trunk.y + trunk.heightM - tile.anchor.y);
        if (hit) return d;
      }
    }
  }
  return Infinity;
}

it.skipIf(!folders.length)('no solid trunk stands within the road, shoulder and margin on any tile', { timeout: 3 * 3600_000 }, async () => {
  const report: Record<string, unknown>[] = [];
  for (const folder of folders) {
    const fetcher: typeof fetch = async input => {
      const path = String(input);
      if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
      return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
    };
    vi.stubGlobal('fetch', fetcher);
    const hope = folder.includes('hope-drive');
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, hope ? 'hope-preview' : undefined);
    const index = chapterIndex ?? parseNationalManifest(await (await fetcher('/world/stream-pilot/manifest.json')).json());
    const trunksByTile = new Map<string, SolidTrunk[]>(), surfaces = new Map<string, Partial<Record<'road' | 'shoulder', SurfaceMesh>> & { anchor?: Vec3 }>();
    const physics = {
      addSurface: () => ({}), removeSurface: () => {},
      trees: { addTile: (id: string, trunks: readonly SolidTrunk[]) => { trunksByTile.set(id, [...trunks]); }, removeTile: () => {} },
    } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
    const renderer = {
      useStreamedSurfaces() {},
      installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
        if (kind === 'road' || kind === 'shoulder') {
          const entry = surfaces.get(id) ?? {};
          entry[kind] = mesh; entry.anchor = { ...anchor! };
          surfaces.set(id, entry);
        }
        return () => {};
      },
    };
    const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal });
    try {
      for (const tile of index.tiles) {
        pilot.resetCoverage();
        expect((await pilot.prepareCoverage({ chainage: (tile.startChainage + tile.endChainage) / 2, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
      }
    } finally { pilot.dispose(); }
    const ids = index.tiles.map(t => t.id), samplers = new Map<string, TileSurfaces>();
    for (const [id, entry] of surfaces) samplers.set(id, { road: new SurfaceSampler([entry.road!], 32), shoulder: new SurfaceSampler([entry.shoulder!], 32), anchor: entry.anchor! });
    // The scan must see the road it measures against: the centreline of every tile is paved.
    for (const tile of index.tiles) {
      const p = route.sample((tile.startChainage + tile.endChainage) / 2), s = samplers.get(tile.id)!;
      expect(s.road.sample(p.x - s.anchor.x, p.z - s.anchor.z, p.y - 5 - s.anchor.y, p.y + 5 - s.anchor.y)).toBeDefined();
    }
    let total = 0, onRoad = 0, nearRoad = 0, nearShoulder = 0, minRoad = Infinity, minShoulder = Infinity;
    const bad: unknown[] = [];
    ids.forEach((id, i) => {
      const near = [ids[i - 1], id, ids[i + 1]].flatMap(k => (k && samplers.get(k)) || []);
      for (const trunk of trunksByTile.get(id) ?? []) {
        total++;
        const road = clearance(trunk, near, 'road', 10), shoulder = clearance(trunk, near, 'shoulder', 6);
        minRoad = Math.min(minRoad, road); minShoulder = Math.min(minShoulder, shoulder);
        if (road === 0) onRoad++;
        if (road < MARGIN_M) nearRoad++;
        if (shoulder < MARGIN_M) nearShoulder++;
        if ((road < MARGIN_M || shoulder < MARGIN_M) && bad.length < 20) bad.push({ id, x: +trunk.x.toFixed(1), z: +trunk.z.toFixed(1), chainage: Math.round(route.project(trunk.x, trunk.z).chainage), road, shoulder });
      }
    });
    const perKm = total / (route.length / 1000);
    const entry = { stage: route.id, tiles: ids.length, trunks: total, trunksPerKm: +perKm.toFixed(1), onRoad, nearRoad, nearShoulder, minRoadClearM: Number.isFinite(minRoad) ? minRoad : '>10', minShoulderClearM: Number.isFinite(minShoulder) ? minShoulder : '>6', examples: bad };
    console.info(JSON.stringify(entry));
    report.push(entry);
    expect(total).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(report, null, 1)); }
});

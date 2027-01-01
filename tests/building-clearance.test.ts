/**
 * Opt-in scan: no roadside building stands on the road, its shoulder or an interchange.
 *
 * Streams the Hope drive's tiles through the real installer, takes the building wall
 * surfaces it hands to the renderer and checks points along every wall's foot, and a ring
 * 2 m outside it, against that tile's and its neighbours' road (ramps and crossroads
 * included), shoulder and bridge structure surfaces at any height the wall occupies.
 *
 *   TCR_BUILDING_CLEARANCE=0-16000 [TCR_BUILDING_CLEARANCE_OUT=artifacts/temp/building-clearance.json] npx vitest run tests/building-clearance.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../src/render/world';
import { loadWorld } from '../src/world/load-world';
import { parseNationalManifest } from '../src/world/national-data';
import { SurfaceSampler } from '../src/world/surface-sampler';
import type { Vec3 } from '../src/world/geodesy';

const range = (process.env.TCR_BUILDING_CLEARANCE ?? '').split('-').map(Number);
const out = process.env.TCR_BUILDING_CLEARANCE_OUT;
const FOLDER = 'assets/geodata/hope-drive/world';
const MARGIN_M = 2;

it.skipIf(range.length !== 2 || !range.every(Number.isFinite))('no building stands on the road, shoulder or a structure', { timeout: 3 * 3600_000 }, async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(FOLDER, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const index = chapterIndex ?? parseNationalManifest(await (await fetcher('/world/stream-pilot/manifest.json')).json());
  const tiles = index.tiles.filter(t => t.endChainage > range[0]! && t.startChainage < range[1]!);
  const surfaces = new Map<string, Partial<Record<string, SurfaceMesh>> & { anchor?: Vec3 }>();
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
      const entry = surfaces.get(id) ?? {};
      entry[kind] = mesh; entry.anchor = { ...anchor! };
      surfaces.set(id, entry);
      return () => {};
    },
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal }, fetcher);
  try {
    for (const tile of tiles) {
      pilot.resetCoverage();
      expect((await pilot.prepareCoverage({ chainage: (tile.startChainage + tile.endChainage) / 2, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
    }
  } finally { pilot.dispose(); }
  const ids = index.tiles.map(t => t.id);
  const paved = (id: string) => {
    const e = surfaces.get(id);
    return e ? (['road', 'shoulder', 'structure'] as const).flatMap(k => e[k] ? [{ kind: k, sampler: new SurfaceSampler([e[k]!], 32), anchor: e.anchor! }] : []) : [];
  };
  let walls = 0, buildings = 0;
  const bad: unknown[] = [], perTile: Record<string, number> = {};
  for (const tile of tiles) {
    const e = surfaces.get(tile.id), mesh = e?.building;
    if (!mesh) continue;
    const i = ids.indexOf(tile.id), near = [ids[i - 1], tile.id, ids[i + 1]].flatMap(k => k ? paved(k) : []);
    const quads = mesh.indices.length / 6;
    walls += quads;
    let tileBuildings = 0;
    for (let q = 0; q < quads; q++) {
      const v = (k: number) => ({ x: mesh.positions[k * 3]! + e.anchor!.x, y: mesh.positions[k * 3 + 1]! + e.anchor!.y, z: mesh.positions[k * 3 + 2]! + e.anchor!.z });
      const a = v(q * 4), b = v(q * 4 + 1), top = v(q * 4 + 2).y;
      if (q === 0 || mesh.positions[(q - 1) * 12 + 3] !== mesh.positions[q * 12]) tileBuildings++;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 0; k <= n && bad.length < 30; k++) {
        const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
        for (let r = 0; r < 9; r++) {
          const dx = r ? Math.cos(r * Math.PI / 4) * MARGIN_M : 0, dz = r ? Math.sin(r * Math.PI / 4) * MARGIN_M : 0;
          for (const s of near) {
            if (s.sampler.sample(x + dx - s.anchor.x, z + dz - s.anchor.z, a.y - 3 - s.anchor.y, top - s.anchor.y)) {
              bad.push({ tile: tile.id, kind: s.kind, chainage: Math.round(route.project(x, z).chainage), x: +x.toFixed(1), z: +z.toFixed(1) });
              break;
            }
          }
        }
      }
    }
    buildings += tileBuildings; perTile[tile.id] = tileBuildings;
  }
  const entry = { range, tiles: tiles.length, buildingsApprox: buildings, wallQuads: walls, perTile, examples: bad };
  console.info(JSON.stringify(entry));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(entry, null, 1)); }
  expect(walls).toBeGreaterThan(0);
  expect(bad).toEqual([]);
});

import { groundBuildingFoundations, type PlacedBuilding } from '../src/world/roadside-buildings';

it('resamples the actual final terrain perimeter before emitting building walls without moving its roof',()=>{
  const b:PlacedBuilding={id:'final-ground-fixture',ring:[{x:10,z:10},{x:20,z:10},{x:20,z:20},{x:10,z:20}],baseY:-.5,topY:6,floorY:.15,bbox:[10,10,20,20]};
  const sampler={sampleHeight:(x:number,z:number)=>Math.abs(x-16)<.2&&Math.abs(z-10)<.2?-2.5:0};
  const [grounded]=groundBuildingFoundations([b],sampler,{x:0,y:0,z:0});
  expect(grounded?.baseY).toBe(-3);
  expect(grounded?.topY).toBe(6);expect(grounded?.floorY).toBe(.15);expect(grounded?.ring).toBe(b.ring);expect(b.baseY).toBe(-.5);
});

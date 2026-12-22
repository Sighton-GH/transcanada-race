/**
 * Opt-in scan on the joined race route: no roadside building stands on the road, its shoulder
 * or a structure, in any section (tests/building-clearance.test.ts does the same for the Hope
 * drive alone). Streams the joined route's tiles every 1.5 km through the real installer, as
 * the game does, and checks points along every wall's foot, and a ring 2 m outside it, against
 * the road, shoulder and structure surfaces of the tile and the tiles streamed next to it.
 *
 *   TCR_RACE_BUILDING_CLEARANCE=171000-300000 [TCR_RACE_BUILDING_CLEARANCE_OUT=artifacts/temp/race-building-clearance.json] npx vitest run tests/race-building-clearance.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, it, vi } from 'vitest';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../src/render/world';
import { loadRaceWorld, type RaceWorld } from '../src/world/race-world';
import { SurfaceSampler } from '../src/world/surface-sampler';
import type { Vec3 } from '../src/world/geodesy';
import { raceWorldFetch } from './support/race-world-fetch';

const range = (process.env.TCR_RACE_BUILDING_CLEARANCE ?? '').split('-').map(Number);
const out = process.env.TCR_RACE_BUILDING_CLEARANCE_OUT;
const MARGIN_M = 2;

function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { waterLevelLocal: section.world.terrain.waterLevelLocal, ground: (x: number, z: number) => section.world.terrain.sampleHeight(x, z) } }));
}

it.skipIf(range.length !== 2 || !range.every(Number.isFinite))('no building stands on the road, shoulder or a structure on the joined route', { timeout: 6 * 3600_000 }, async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  const race = await loadRaceWorld(raceWorldFetch());
  const { route, manifest } = race;
  const surfaces = new Map<string, Partial<Record<string, SurfaceMesh>> & { anchor?: Vec3 }>();
  const order: string[] = [];
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
      if (!surfaces.has(id)) order.push(id);
      const entry = surfaces.get(id) ?? {};
      entry[kind] = mesh; entry.anchor = { ...anchor! };
      surfaces.set(id, entry);
      return () => {};
    },
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  try {
    for (let chainage = Math.max(0, range[0]!); chainage < Math.min(route.length, range[1]!); chainage += 1500) {
      pilot.resetCoverage();
      expect((await pilot.prepareCoverage({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
    }
  } finally { pilot.dispose(); }
  const paved = (id: string) => {
    const e = surfaces.get(id);
    return e ? (['road', 'shoulder', 'structure'] as const).flatMap(k => e[k] ? [{ kind: k, sampler: new SurfaceSampler([e[k]!], 32), anchor: e.anchor! }] : []) : [];
  };
  let walls = 0;
  const bad: unknown[] = [], perTile: Record<string, number> = {};
  for (const [i, id] of order.entries()) {
    const e = surfaces.get(id)!, mesh = e.building;
    if (!mesh) continue;
    const near = order.slice(Math.max(0, i - 2), i + 3).flatMap(paved);
    const quads = mesh.indices.length / 6;
    walls += quads; perTile[id] = quads;
    for (let q = 0; q < quads; q++) {
      const v = (k: number) => ({ x: mesh.positions[k * 3]! + e.anchor!.x, y: mesh.positions[k * 3 + 1]! + e.anchor!.y, z: mesh.positions[k * 3 + 2]! + e.anchor!.z });
      const a = v(q * 4), b = v(q * 4 + 1), top = v(q * 4 + 2).y;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 0; k <= n && bad.length < 30; k++) {
        const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
        for (let r = 0; r < 9; r++) {
          const dx = r ? Math.cos(r * Math.PI / 4) * MARGIN_M : 0, dz = r ? Math.sin(r * Math.PI / 4) * MARGIN_M : 0;
          for (const s of near) {
            if (s.sampler.sample(x + dx - s.anchor.x, z + dz - s.anchor.z, a.y - 3 - s.anchor.y, top - s.anchor.y)) {
              bad.push({ tile: id, kind: s.kind, chainage: Math.round(route.project(x, z).chainage), x: +x.toFixed(1), z: +z.toFixed(1) });
              break;
            }
          }
        }
      }
    }
  }
  const entry = { range, tiles: order.length, tilesWithBuildings: Object.keys(perTile).length, wallQuads: walls, perTile, examples: bad };
  console.info(JSON.stringify({ ...entry, perTile: undefined }));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(entry, null, 1)); }
  expect(walls).toBeGreaterThan(0);
  expect(bad).toEqual([]);
});

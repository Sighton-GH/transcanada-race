/**
 * Opt-in audit of the ground the game draws along the joined race route: where a car could look
 * through it. Streams the route's tiles through the real installer, as the game does, and at
 * every `TCR_TERRAIN_AUDIT_STEP_M` metres of road probes straight down on both sides at 4 m spacing,
 * against the terrain, road, shoulder, structure and water of the tile and its neighbours.
 * It records, per side, how far out the ground reaches before the first miss, and every miss with
 * ground beyond it (a hole). Writes the per-tile figures and the worst places as JSON.
 *
 *   TCR_TERRAIN_AUDIT=0-943650 [TCR_TERRAIN_AUDIT_STEP_M=25] [TCR_TERRAIN_AUDIT_OUT=artifacts/temp/terrain-audit.json] npx vitest run tests/terrain-coverage-audit.test.ts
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

const range = (process.env.TCR_TERRAIN_AUDIT ?? '').split('-').map(Number);
const out = process.env.TCR_TERRAIN_AUDIT_OUT;
const STEP_M = Number(process.env.TCR_TERRAIN_AUDIT_STEP_M ?? 25), PROBE_M = 4, REACH_M = Number(process.env.TCR_TERRAIN_AUDIT_REACH_M ?? 800);
const GROUND = ['terrain', 'road', 'shoulder', 'structure', 'water-silty', 'water-clear', 'water-sea'];

function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { waterLevelLocal: section.world.terrain.waterLevelLocal, ground: (x: number, z: number) => section.world.terrain.sampleHeight(x, z) } }));
}

it.skipIf(range.length !== 2 || !range.every(Number.isFinite))('measures where the drawn ground along the joined route can be seen through', { timeout: 8 * 3600_000 }, async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  const race = await loadRaceWorld(raceWorldFetch());
  const { route, manifest } = race;
  const tiles = new Map<string, { surfaces: SurfaceMesh[]; anchor?: Vec3; interval?: readonly [number, number] }>();
  const order: string[] = [];
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
      if (!tiles.has(id)) { order.push(id); tiles.set(id, { surfaces: [] }); }
      const entry = tiles.get(id)!;
      if (GROUND.includes(kind)) entry.surfaces.push({ positions: mesh.positions, indices: mesh.indices });
      if (kind === 'terrain' && mesh.interval) entry.interval = mesh.interval;
      if (anchor) entry.anchor = { ...anchor };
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

  const perTile: Record<string, { from: number; to: number; minLeft: number; minRight: number; medianLeft: number; medianRight: number; holes: number }> = {};
  const holes: unknown[] = [], narrow: unknown[] = [];
  let probes = 0, holeCount = 0;
  for (const [i, id] of order.entries()) {
    const tile = tiles.get(id)!;
    if (!tile.interval || !tile.anchor) continue;
    const near = order.slice(Math.max(0, i - 1), i + 2).map(k => tiles.get(k)!).filter(t => t.anchor && t.surfaces.length)
      .map(t => ({ sampler: new SurfaceSampler(t.surfaces, 32), anchor: t.anchor! }));
    const covered = (x: number, z: number) => near.some(s => s.sampler.sample(x - s.anchor.x, z - s.anchor.z) !== undefined);
    const lefts: number[] = [], rights: number[] = [];
    let tileHoles = 0;
    const [from, to] = tile.interval;
    for (let c = Math.ceil(from / STEP_M) * STEP_M; c < to; c += STEP_M) {
      const p = route.sample(c);
      for (const side of [-1, 1]) {
        let reach = -1, missFrom = -1;
        for (let d = 0; d <= REACH_M; d += PROBE_M) {
          const off = side * d, x = p.x + Math.cos(p.heading) * off, z = p.z - Math.sin(p.heading) * off;
          probes++;
          if (covered(x, z)) {
            if (missFrom >= 0 && reach >= 0) {
              tileHoles++; holeCount++;
              if (holes.length < 400) holes.push({ tile: id, chainage: c, side: side < 0 ? 'left' : 'right', fromM: missFrom, toM: d });
            }
            missFrom = -1;
            if (reach < 0 && d > 0) reach = -1;
          } else {
            if (reach < 0) reach = d;
            if (missFrom < 0) missFrom = d;
          }
        }
        // Reach: distance from the road to the first miss (REACH_M when the ground runs on to the probe limit).
        const r = reach < 0 ? REACH_M : reach;
        (side < 0 ? lefts : rights).push(r);
        if (r < 150 && narrow.length < 400) narrow.push({ tile: id, chainage: c, side: side < 0 ? 'left' : 'right', reachM: r });
      }
    }
    const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
    perTile[id] = { from: Math.round(from), to: Math.round(to), minLeft: Math.min(...lefts), minRight: Math.min(...rights), medianLeft: med(lefts), medianRight: med(rights), holes: tileHoles };
  }
  const entry = { range, stepM: STEP_M, tiles: order.length, probes, holeCount, perTile, holes, narrow };
  console.info(JSON.stringify({ range, tiles: order.length, probes, holeCount, narrowPlaces: narrow.length }));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(entry, null, 1)); }
  expect(order.length).toBeGreaterThan(0);
});

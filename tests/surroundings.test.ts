/**
 * The roads beside the highway are one network with it, on both sides from Horseshoe Bay to Banff: none stops where the
 * map goes on, those that meet the highway on the map meet it in the game, and what is built comes down on the land.
 * On the game of 25 December 2026 the first count was 1371 (829 of them within 60 m of the middle of the highway) and 21 roads of 915 met it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { LandFit, isHighway1, wetRow, type MappedRoad } from '../scripts/surroundings/land-fit';
import { looseEnds, mapEnds, type LooseEnd } from '../scripts/surroundings/loose-ends';
import { LAND_CELLS } from '../src/world/generated/land-cells';
import { frameAt } from '../src/world/interchanges';
import type { LandCell } from '../src/world/land-map';
import { linkPlans } from '../src/world/road-links';
import type { WorldRoute } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles, raceWorld } from './support/ground-tiles';

const unzip = <T>(path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString()) as T;
const legs = (JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: Array<{ servedAt: string; world: string }> }).legs;
const mappedRoads = (): MappedRoad[] => unzip<{ ways: MappedRoad[] }>('tools/road-links/highway-1-roads.json.gz').ways;
function drawnCells(route: WorldRoute, servedAt: string): LandCell[] {
  const folder = join(legs.find(l => l.servedAt === servedAt)!.world, 'land'), index = LAND_CELLS[route.id] ?? {}, files = readdirSync(folder);
  return Object.values(index).map(([sha]) => JSON.parse(readFileSync(join(folder, files.find(f => f.endsWith(`-${sha.slice(0, 12)}.json`))!), 'utf8')) as LandCell);
}
function near(route: WorldRoute, roads: readonly MappedRoad[]): MappedRoad[] {
  const box = [Infinity, -Infinity, Infinity, -Infinity] as [number, number, number, number];
  for (let s = 0; s <= route.length; s += 500) { const g = route.frame.toGlobal(route.sample(s)); box[0] = Math.min(box[0], g.lat); box[1] = Math.max(box[1], g.lat); box[2] = Math.min(box[2], g.lon); box[3] = Math.max(box[3], g.lon); }
  return roads.filter(w => w.points.some(p => p[0] > box[0] - .02 && p[0] < box[1] + .02 && p[1] > box[2] - .03 && p[1] < box[3] + .03));
}

describe('the roads beside the highway', () => {
  it('go on wherever the map takes them, km 0 to 944', async () => {
    const race = await raceWorld(), roads = mappedRoads(), mapped = unzip<Record<string, Record<string, LandCell>>>('tools/surroundings/land-cells.json.gz'), found: Array<LooseEnd & { km: number }> = [];
    for (const section of race.sections) {
      const { route } = section.world, fit = new LandFit(route);
      for (const end of looseEnds(route, drawnCells(route, section.leg.servedAt), mapEnds(route, Object.values(mapped[route.id]!), near(route, roads)), q => fit.place(q))) found.push({ ...end, km: (end.s + section.offsetM) / 1000 });
    }
    const list = (ends: typeof found) => ends.map(e => `km ${e.km.toFixed(2)}, ${e.lateral.toFixed(0)} m: ${e.what} ${e.id}`).join('\n');
    const close = found.filter(e => Math.abs(e.lateral) < 60);
    // What is left lies beside the stretches where the highway was rebuilt on another line, and at rivers that only the map's road bridges.
    expect(close.length, list(close)).toBeLessThanOrEqual(6); expect(found.length, list(found)).toBeLessThanOrEqual(75);
  }, 120_000);

  it('meet the highway where the map has them meet it', async () => {
    const race = await raceWorld(), roads = mappedRoads() as Array<MappedRoad & { nodes: number[] }>, highway = new Map<number, readonly [number, number, number]>();
    for (const w of roads) if (isHighway1(w.tags)) w.nodes.forEach((n, i) => { if (n >= 0) highway.set(n, w.points[i]!); });
    const at = new Map<number, string>();
    for (const w of roads) if (!isHighway1(w.tags) && /^(primary|secondary|tertiary|unclassified|residential|living_street|track)$/.test(w.tags.highway ?? '')) for (const n of w.nodes) if (highway.has(n)) at.set(n, w.tags.name ?? w.tags.highway!);
    let met = 0; const missing: string[] = [];
    for (const [node, name] of at) {
      const [lat, lon] = highway.get(node)!; let best: { d: number; s: number; route: WorldRoute; offsetM: number } | null = null;
      for (const { world: { route }, offsetM } of race.sections) { const p = route.frame.toLocal({ lat, lon, height: 0 }); for (let s = 0; s <= route.length; s += 60) { const q = route.sample(s), d = Math.hypot(q.x - p.x, q.z - p.z); if (!best || d < best.d) best = { d, s, route, offsetM }; } }
      if (!best || best.d > 400) continue;
      const { route } = best, p = route.frame.toLocal({ lat, lon, height: route.sample(best.s).height }), s = route.project(p.x, p.z, best.s, 200).chainage;
      if (linkPlans(route, s - 60, s + 60).some(g => g.links.some(l => l.spec.meets && Math.abs(l.rows[l.spec.meets === 'start' ? 0 : l.rows.length - 1]!.s - s) < 45))) met++; else missing.push(`km ${((s + best.offsetM) / 1000).toFixed(2)} ${name}`);
    }
    expect(met + missing.length).toBeGreaterThan(500); expect(missing.length, missing.join('\n')).toBeLessThan((met + missing.length) * .06);
  }, 60_000);

  it('come down on the land where the map takes them on over it', async () => {
    const ranges: ReadonlyArray<readonly [number, number]> = [[64_500, 66_500], [208_500, 210_500], [278_000, 280_000], [440_000, 444_500], [598_000, 606_000]], { race, tiles } = await drawnTiles(ranges), off: string[] = []; let ends = 0;
    const ground = tiles.map(t => { const g = t.surfaces.find(s => s.kind === 'terrain')!; return { t, s: new SurfaceSampler([{ positions: g.positions, indices: g.indices }], 32) }; });
    for (const [from, to] of ranges) for (const section of race.sections) {
      const { route } = section.world, a = from - section.offsetM, b = to - section.offsetM; if (a > route.length || b < 0) continue; const move = route.frame.transformTo(race.route.frame);
      for (const plan of linkPlans(route, a, b)) for (const l of plan.links) for (const [k, step, open] of [[0, 1, !l.spec.startsOn && !l.leaves && l.spec.meets !== 'start'], [l.rows.length - 1, -1, !l.spec.endsOn && !l.joins && l.spec.meets !== 'end']] as const) {
        const row = l.rows[k]!, inner = l.rows[k + 2 * step]!; if (l.spec.kind !== 'road' || !open || !l.spec.goesOn || row.s < a || row.s >= b) continue;
        // Three metres on, where the painted street takes over.
        const n = Math.hypot(row.x - inner.x, row.z - inner.z) || 1, q = move.point({ x: row.x + (row.x - inner.x) / n * 3, y: row.y, z: row.z + (row.z - inner.z) / n * 3 }); let gap = Infinity;
        for (const { t, s } of ground) { const h = s.sampleHeight(q.x - t.anchor.x, q.z - t.anchor.z); if (h !== undefined) gap = Math.min(gap, Math.abs(q.y - h - t.anchor.y)); }
        ends++; if (gap > 1) off.push(`km ${((row.s + section.offsetM) / 1000).toFixed(2)} ${l.spec.id}: ${gap.toFixed(1)} m`);
      }
    }
    expect(ends).toBeGreaterThan(40); expect(off.length, off.join('\n')).toBeLessThanOrEqual(ends * .1);
  }, 180_000);

  it('are not painted beside the highway as a second one', async () => {
    const race = await raceWorld(), doubled: string[] = [];
    for (const { world: { route }, leg, offsetM } of race.sections) for (const cell of drawnCells(route, leg.servedAt)) for (const [kind, half, , flat] of cell.streets) {
      // A wide street that runs in the highway's own direction within its pavement for more than sixty metres.
      if (kind !== 0 || half < 40) continue; let x = cell.i * 4096, z = cell.j * 4096, along = 0, last: { s: number; x: number; z: number } | null = null;
      for (let k = 0; k < flat.length; k += 2) {
        x += flat[k]! * .5; z += flat[k + 1]! * .5; let s = -1, best = 60 ** 2; if (last) s = route.project(x, z, last.s, 300).chainage; else for (let m = 0; m <= route.length; m += 100) { const p = route.sample(m), d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; s = m; } }
        if (s < 0) { last = null; continue; } const f = frameAt(route, s), d = Math.abs((x - f.x) * f.nx + (z - f.z) * f.nz); if (last && d < 5) along += Math.hypot(x - last.x, z - last.z); last = d < 60 ? { s, x, z } : null;
        if (along > 60) { doubled.push(`km ${((s + offsetM) / 1000).toFixed(2)}`); break; }
      }
    }
    expect(doubled).toEqual([]);
  }, 120_000);
});

it('keeps street continuations off filled water and ignores incomplete shoreline rows', () => {
  const lake = [[0, 0], [6, 0], [6, 6], [0, 6], [0, 0]] as const;
  const island = [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]] as const;
  expect(wetRow([lake.slice(0, -1)], 3, 3)).toBe(false);
  expect(wetRow([lake], 3, 3)).toBe(true);
  expect(wetRow([lake, island], 3, 3)).toBe(false);
  expect(wetRow([lake, island], 5, 3)).toBe(true);
});

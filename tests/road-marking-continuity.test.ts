/**
 * G03/G22: whole-route walk of the Hope drive's painted lines, built exactly as the game
 * builds them for each streamed road tile (world.ts paint: tileMarkingSamples ->
 * carriagewayMarkingLines draped on that tile's installed, reshaped and graded pavement).
 *
 * Solid lines (the yellow median-side line, the white edge line and their mirrored
 * opposite-carriageway copies) must run without a break from tile to tile and must sit
 * MARKING_LIFT_M above the pavement everywhere, not only at the 12 m mesh rows: paint
 * below the pavement is hidden, which is what showed as gaps in the solid lines. Dashed
 * lane lines must keep the 3 m dash / 12 m period across tile joins.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { MarkingDrape } from '../src/render/marking-drape';
import { breakEdgeLines } from '../src/render/interchange-markings';
import { edgeLineBreaks } from '../src/world/interchanges';
import { carriagewayMarkingLines, LANE_DASH_M, LANE_DASH_PERIOD_M, MARKING_LIFT_M, tileMarkingSamples, tileMarkingSurround, type MarkingLine } from '../src/render/road-markings';
import { westboundProfile } from '../src/world/westbound';
import { medianAt } from '../src/world/medians';
import { loadWorld } from '../src/world/load-world';
import { buildRoadGeometry } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { linkEdgeBreaks } from '../src/world/road-links';
import { SurfaceSampler } from '../src/world/surface-sampler';

const folder = 'assets/geodata/hope-drive/world';
type Vec = { x: number; y: number; z: number };
interface Tile { id: string; interval: readonly [number, number]; anchor: Vec; pavement: SurfaceSampler; lines: MarkingLine[] }

/** Stretches that overlap or meet read as one break in the line. */
const joined = (list: ReturnType<typeof edgeLineBreaks>) => [...list].sort((a, b) => +a.mirrored - +b.mirrored || a.fromM - b.fromM).reduce<ReturnType<typeof edgeLineBreaks>>((out, b) => { const last = out.at(-1); if (last && last.mirrored === b.mirrored && b.fromM <= last.toM + 1e-3) last.toM = Math.max(last.toM, b.toM); else out.push({ ...b }); return out; }, []);

let route: WorldRoute;
let breaks: ReturnType<typeof edgeLineBreaks> = [];
const brokenAt = new Set<string>();
const tiles: Tile[] = [];

beforeAll(async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const world = await loadWorld(fetcher, 'hope-preview');
  route = world.route;
  breaks = joined([...edgeLineBreaks(route), ...linkEdgeBreaks(route, 0, route.length)]);
  const samples = buildRoadGeometry(route).samples;
  const seen = new Set<string>();
  const noCollision = { addSurface: () => ({}), removeSurface: () => {} } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const pilot = await WorldStreamingPilot.install(route, world.manifest.route.sha256, world.manifest.terrain!.sha256, noCollision, {
    useStreamedSurfaces() {},
    installStreamedSurface(id, kind, mesh, _uvs, anchor) {
      if (kind !== 'road' || seen.has(id)) return () => {};
      seen.add(id);
      const at = { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 }, interval = mesh.interval!;
      // The same call world.ts makes for each installed road tile: the highway's paint drapes
      // on the highway's own pavement (paintSurface), not on interchange ramps or crossroads.
      const own = mesh.overlays?.paintSurface ?? mesh;
      const lines = breakEdgeLines(carriagewayMarkingLines(tileMarkingSamples(samples, interval, at), chainage => route.hasOppositeCarriageway(chainage), new MarkingDrape([own]), tileMarkingSurround(samples, interval, at), chainage => medianAt(route.id, chainage).gapM, undefined, undefined, chainage => westboundProfile(route.id, chainage)), mesh.overlays?.edgeBreaks ?? []);
      tiles.push({ id, interval, anchor: at, pavement: new SurfaceSampler([own], 16), lines });
      return () => {};
    },
  }, new AbortController().signal, undefined, 'handoff', world.chapterIndex, { waterLevelLocal: -1e6 });
  try {
    const ends = (JSON.parse(readFileSync(join(folder, 'stream-pilot', 'manifest.json'), 'utf8')) as { tiles: Array<{ startChainage: number; endChainage: number }> }).tiles;
    for (const tile of ends) {
      // Walk forward with the same pilot. Adjacent demands share resident
      // tiles, and the installer already records each road id only once.
      const ready = await pilot.prepareCoverage({ chainage: Math.min(route.length - 1, (tile.startChainage + tile.endChainage) / 2), velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
      expect(ready.ready).toBe(true);
    }
  } finally { pilot.dispose(); }
  tiles.sort((a, b) => a.interval[0] - b.interval[0]);
}, 600_000);

afterAll(() => vi.unstubAllGlobals());

const isSolid = (line: MarkingLine) => line.kind === 'median' || line.kind === 'edge';
const key = (line: MarkingLine) => `${line.mirrored ? 'opposite ' : ''}${line.kind}${line.lane === undefined ? '' : ` ${line.lane}`}`;
const world = (tile: Tile, p: readonly number[]) => ({ x: p[0]! + tile.anchor.x, y: p[1]! + tile.anchor.y, z: p[2]! + tile.anchor.z });

/** Along-line metres where the paint is hidden: less than 5 mm above (or under) the pavement. */
function hiddenRuns(tile: Tile, line: MarkingLine, stepM = .25) {
  const positions: number[] = [], indices: number[] = [];
  for (const row of line.rows) positions.push(...row.left, ...row.right);
  for (let i = 1; i < line.rows.length; i++) { const a = (i - 1) * 2, c = i * 2; indices.push(a, c, a + 1, a + 1, c, c + 1); }
  const paint = new SurfaceSampler([{ positions, indices }], 16);
  let longest = 0, run = 0, total = 0, checked = 0, offPavement = 0, worst = Infinity, highest = -Infinity;
  for (let i = 1; i < line.rows.length; i++) {
    const a = line.rows[i - 1]!, b = line.rows[i]!;
    const length = Math.hypot(b.left[0] - a.left[0], b.left[2] - a.left[2]);
    const steps = Math.max(1, Math.ceil(length / stepM));
    for (let k = 0; k < steps; k++) {
      const t = (k + .5) / steps;
      let hidden = false;
      for (const s of [.08, .5, .92]) {
        const x = (a.left[0] + (b.left[0] - a.left[0]) * t) * (1 - s) + (a.right[0] + (b.right[0] - a.right[0]) * t) * s;
        const z = (a.left[2] + (b.left[2] - a.left[2]) * t) * (1 - s) + (a.right[2] + (b.right[2] - a.right[2]) * t) * s;
        const top = paint.sampleHeight(x, z);
        if (top === undefined) continue;
        const ground = tile.pavement.sampleHeight(x, z);
        if (ground === undefined) { offPavement++; continue; }
        checked++;
        const clearance = top - ground;
        worst = Math.min(worst, clearance); highest = Math.max(highest, clearance);
        if (clearance < .005) hidden = true;
      }
      if (hidden) { run += length / steps; total += length / steps; longest = Math.max(longest, run); } else run = 0;
    }
  }
  return { longest, total, checked, offPavement, worst, highest };
}

describe('Hope route road markings, every streamed tile', () => {
  it('walks every road tile of the route', () => {
    expect(tiles.length).toBe(78);
    expect(tiles[0]!.interval[0]).toBe(0);
    expect(tiles.at(-1)!.interval[1]).toBeCloseTo(route.length, 3);
    for (let i = 1; i < tiles.length; i++) expect(tiles[i]!.interval[0]).toBe(tiles[i - 1]!.interval[1]);
  });

  it('keeps every solid line on top of the pavement, between the mesh rows too', () => {
    const report: Record<string, { longest: number; total: number; checked: number; worst: number; highest: number }> = {};
    for (const tile of tiles) for (const line of tile.lines.filter(isSolid)) {
      const r = hiddenRuns(tile, line), k = key(line), sum = report[k] ??= { longest: 0, total: 0, checked: 0, worst: Infinity, highest: -Infinity };
      sum.longest = Math.max(sum.longest, r.longest); sum.total += r.total; sum.checked += r.checked;
      sum.worst = Math.min(sum.worst, r.worst); sum.highest = Math.max(sum.highest, r.highest);
      if (r.longest > .05) throw new Error(`${k} is hidden under the pavement for ${r.longest.toFixed(2)} m in tile ${tile.id} (${tile.interval.map(n => n.toFixed(0)).join('-')} m)`);
    }
    for (const k of ['median', 'edge', 'opposite median', 'opposite edge']) {
      expect(report[k], k).toBeDefined();
      expect(report[k]!.checked, k).toBeGreaterThan(100_000);
      // The paint follows the pavement plane by plane at MARKING_LIFT_M (within float32 rounding).
      expect(report[k]!.worst, k).toBeGreaterThan(MARKING_LIFT_M - .004);
      expect(report[k]!.highest, k).toBeLessThan(MARKING_LIFT_M + .004);
    }
  }, 300_000);

  it('joins every solid line from tile to tile without a gap', () => {
    const pieces = new Map<string, Array<{ from: number; to: number; start: Vec; end: Vec; tile: Tile }>>();
    for (const tile of tiles) for (const line of tile.lines.filter(isSolid)) {
      const first = line.rows[0]!, last = line.rows.at(-1)!;
      const centre = (row: typeof first) => world(tile, row.left.map((n, i) => (n + row.right[i]!) / 2));
      // Within a tile the strip is continuous by construction; check its rows only advance.
      for (let i = 1; i < line.rows.length; i++) {
        const a = line.rows[i - 1]!, b = line.rows[i]!;
        assert(b.v > a.v, 'Paint rows must advance');
        // Twelve metres of our road and what rounding adds; round the outside of a bend the other direction's own road runs further.
        const gap = Math.hypot(b.left[0] - a.left[0], b.left[2] - a.left[2]); let most = 12.5;
        if (gap >= most && line.mirrored) { const p = world(tile, a.left), here = route.project(p.x, p.z, a.v, 200), turn = Math.abs(route.sample(b.v + 12).heading - route.sample(a.v - 12).heading); most += Math.abs(here.lateral) * Math.min(turn, .1); }
        assert(gap < most, `Paint row gap of ${gap.toFixed(2)} m must be below ${most.toFixed(2)} m`);
      }
      const list = pieces.get(key(line)) ?? [];
      list.push({ from: Math.max(0, first.v), to: last.v, start: centre(first), end: centre(last), tile });
      pieces.set(key(line), list);
    }
    for (const [k, list] of pieces) {
      list.sort((a, b) => a.from - b.from);
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1]!, b = list[i]!;
        // Beside an interchange's full-width auxiliary lane the solid edge line gives way to the
        // dotted lane-drop line (edgeLineBreaks): the gap must be exactly such a span.
        if (k.endsWith('edge') && b.from - a.to > 1e-3 && breaks.some(x => x.mirrored === k.startsWith('opposite') && Math.abs(x.fromM - a.to) < .01 && Math.abs(x.toM - b.from) < .01)) {
          brokenAt.add(`${k} ${a.to.toFixed(0)}`);
          continue;
        }
        // (A join may differ by millimetres, more across a wide grass median; .01 as below.)
        if (k.startsWith('opposite') && b.from - a.to > .01) {
          // The modelled opposite carriageway (and its paint) is absent here on purpose.
          const between = [a.to + 1, (a.to + b.from) / 2, b.from - 1].filter(c => c > a.to && c < b.from);
          expect(between.some(c => !route.hasOppositeCarriageway(c)), `${k} gap ${a.to}-${b.from}`).toBe(true);
          continue;
        }
        // Pieces meet at the same chainage. The opposite pieces are cut where they leave each
        // tile's pavement, whose join is not square to this carriageway's chainage, so their
        // chainages can differ by millimetres; the world-space gap below is the real test.
        expect(Math.abs(b.from - a.to), `${k} join at ${a.to.toFixed(1)} m`).toBeLessThan(k.startsWith('opposite') ? .01 : 1e-3);
        const gap = Math.hypot(b.start.x - a.end.x, b.start.z - a.end.z), step = Math.abs(b.start.y - a.end.y);
        expect(gap, `${k} join at ${a.to.toFixed(1)} m`).toBeLessThan(.01);
        expect(step, `${k} join at ${a.to.toFixed(1)} m`).toBeLessThan(.01);
      }
      if (!k.startsWith('opposite')) {
        // An entry lane may already run beside the first metres: its dashed line stands in for the edge there.
        const first = list[0]!.from, entry = k.endsWith('edge') && breaks.some(x => !x.mirrored && x.fromM <= .01 && Math.abs(x.toM - first) < .01);
        expect(entry ? 0 : first).toBe(0); if (entry) brokenAt.add(`${k} 0`);
        expect(list.at(-1)!.to).toBeCloseTo(route.length, 3);
      }
    }
    // Every interchange auxiliary lane broke its carriageway's edge line, and nothing else did.
    expect(breaks.length).toBeGreaterThan(0);
    expect(brokenAt.size).toBe(breaks.length);
  }, 300_000);

  it('keeps the lane lines dashed, 3 m of paint in every 12 m, across tile joins', () => {
    const dashes = new Map<string, Array<{ from: number; to: number; start: Vec; end: Vec }>>();
    let hidden = 0, pieces = 0;
    for (const tile of tiles) for (const line of tile.lines.filter(l => l.kind === 'dash')) {
      pieces++;
      assert(line.rows.length >= 2, 'Each dash needs at least two rows');
      if (hiddenRuns(tile, line, .5).longest > .05) hidden++;
      const first = line.rows[0]!, last = line.rows.at(-1)!;
      const list = dashes.get(key(line)) ?? [];
      list.push({ from: first.v, to: last.v, start: world(tile, first.left), end: world(tile, last.left) });
      dashes.set(key(line), list);
    }
    expect(hidden).toBe(0);
    let whole = 0, joined = 0, odd = 0;
    for (const list of dashes.values()) {
      list.sort((a, b) => a.from - b.from);
      // A dash cut by a tile join is drawn in two pieces that meet exactly.
      const merged: Array<{ from: number; to: number }> = [];
      for (let i = 0; i < list.length; i++) {
        const piece = list[i]!, prev = list[i - 1], last = merged.at(-1);
        if (last && prev && Math.abs(piece.from - prev.to) < 1e-3) {
          expect(Math.hypot(piece.start.x - prev.end.x, piece.start.z - prev.end.z)).toBeLessThan(.01);
          last.to = piece.to; joined++;
        } else merged.push({ from: piece.from, to: piece.to });
      }
      for (const dash of merged) {
        const phase = ((dash.from % LANE_DASH_PERIOD_M) + LANE_DASH_PERIOD_M) % LANE_DASH_PERIOD_M;
        assert(dash.to - dash.from <= LANE_DASH_M + 1e-3, 'Dash exceeds the permitted length');
        if (Math.abs(dash.to - dash.from - LANE_DASH_M) < 1e-3 && (phase < 1e-3 || phase > LANE_DASH_PERIOD_M - 1e-3)) whole++; else odd++;
      }
    }
    expect(pieces).toBeGreaterThan(30_000);
    expect(joined).toBeGreaterThan(50);
    // Only dashes clipped at the very start of the route (negative approach chainage) or
    // where a lane begins or ends are not whole 3 m dashes on the 12 m grid.
    expect(odd).toBeLessThan(whole * .002);
  }, 300_000);
});

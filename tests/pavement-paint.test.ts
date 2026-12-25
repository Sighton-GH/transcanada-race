/** The paint of a road tile laid off the page or in pieces (src/render/pavement-paint.ts), and the drape under it. */
import { expect, it } from 'vitest';
import { breakEdgeLines } from '../src/render/interchange-markings';
import { MarkingDrape } from '../src/render/marking-drape';
import { packPartition, partitionSurface } from '../src/render/mesh-geometry';
import { laidPaint, layPaint, type PaintedPavement } from '../src/render/pavement-paint';
import { carriagewayMarkingLines, featherStrip, markingStrips, twoWayMarkingLines, type Lay, type Strip } from '../src/render/road-markings';
import type { RoadMeshSample } from '../src/world/road-surface';
import { SurfaceSampler } from '../src/world/surface-sampler';

const random = (seed: number) => () => { seed = Math.imul(seed ^ seed >>> 15, 1 | seed); seed ^= seed + Math.imul(seed ^ seed >>> 7, 61 | seed); return ((seed ^ seed >>> 14) >>> 0) / 2 ** 32; };
/** A bending, climbing road of twisted 12 m pieces with a second carriageway beside it, and its rows. */
function road(seed: number): { rows: RoadMeshSample[]; pavement: PaintedPavement } {
  const next = random(seed), rows: RoadMeshSample[] = [], positions: number[] = [], indices: number[] = [];
  let heading = next() * 6, x = 0, z = 0, y = 0;
  for (let i = 0; i < 40; i++) {
    rows.push({ chainage: 600 + i * 12, x, y, z, heading, width: 12.8, miterScale: 1 } as unknown as RoadMeshSample);
    const nx = Math.cos(heading), nz = -Math.sin(heading);
    for (const lateral of [-26, -12, -7, 0, 7]) positions.push(x + nx * lateral, y + (next() - .5) * .6, z + nz * lateral);
    if (i) for (const k of [0, 2, 3]) { const a = (i - 1) * 5 + k; indices.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    x += Math.sin(heading) * 12; z += Math.cos(heading) * 12; y += (next() - .5) * .8; heading += (next() - .5) * .1;
  }
  return { rows, pavement: { positions, indices } };
}
const bridge = (at: number): NonNullable<NonNullable<PaintedPavement['overlays']>['paint']>[number] => ({ colour: at % 2 ? 'white' : 'yellow', rows: [0, 1, 2, 3].map(i => ({ left: [i * 9 - 4, 0, at * 40], right: [i * 9 - 4, 0, at * 40 + .2], v: i * 9 })) });

it('finds the same heights as the general surface sampler, on the pavement and off it', () => {
  for (const seed of [1, 2, 3]) {
    const { pavement } = road(seed), drape = new MarkingDrape([pavement]), sampler = new SurfaceSampler([pavement], 64), next = random(seed + 50);
    let on = 0;
    for (let i = 0; i < 20_000; i++) {
      const a = Math.floor(next() * pavement.positions.length / 3) * 3, x = pavement.positions[a]! + (next() - .5) * 30, z = pavement.positions[a + 2]! + (next() - .5) * 30, height = sampler.sampleHeight(x, z);
      expect(drape.covers(x, z)).toBe(height !== undefined);
      if (height === undefined) continue;
      on++; expect(drape.height(x, z)).toBeCloseTo(height, 9);
    }
    expect(on).toBeGreaterThan(5000);
    // Just past the end the nearest pavement's plane goes on; metres away there is none.
    expect(new MarkingDrape([{ positions: [0, 1, 0, 10, 1, 0, 0, 2, 10], indices: [0, 2, 1] }]).height(5, -.1)).toBeCloseTo(.99, 6);
    expect(drape.height(9999, 9999)).toBeUndefined();
  }
  expect(() => new MarkingDrape([{ positions: [0, 0, 0], indices: [0, 1, 2] }])).toThrow(); expect(() => new MarkingDrape([{ positions: [0, NaN, 0], indices: [0, 0, 0] }])).toThrow();
});

it('lays planned lines later exactly as they are laid at once, whole or piece by piece', () => {
  for (const seed of [4, 5]) {
    const { rows, pavement } = road(seed), edgeBreaks = [{ mirrored: false, fromM: 700, toM: 760 }], paint = [1, 2, 3].map(bridge), tile: PaintedPavement = { ...pavement, overlays: { paint, edgeBreaks } };
    const own = rows.slice(3, -3), drape = new MarkingDrape([pavement]);
    for (const plan of [(lay: Lay) => carriagewayMarkingLines(own, c => c > 700, lay, rows), (lay: Lay) => twoWayMarkingLines(own, lay)]) {
      const strips = markingStrips(breakEdgeLines(plan(drape), edgeBreaks)), built = (strip: Strip) => { const wide = featherStrip(strip); return partitionSurface(wide.positions, wide.indices, wide.uvs, []).map(packPartition); };
      const laid = laidPaint(plan('later'), tile), steps = [...layPaint(plan('later'), tile)];
      expect(laid.center).toEqual(built(strips.center)); expect(laid.edges).toEqual(built(strips.edges));
      expect(laid.interchange!.white.length).toBeGreaterThan(0); expect(laid.interchange!.yellow.length).toBeGreaterThan(0);
      // Short enough to stop between any two lines.
      expect(steps.length).toBeGreaterThan(plan('later').length + paint.length);
    }
  }
});

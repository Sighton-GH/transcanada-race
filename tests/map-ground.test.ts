import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { ground } from '../scripts/map-maker/ground/index.ts';
import { spline, through } from '../scripts/map-maker/ground/spline.ts';
import { ocean, shoreline, seaAreas } from '../scripts/map-maker/ground/coast.ts';
import { preservation, terrainTable } from '../scripts/map-maker/ground/retention.ts';
import { rings } from '../scripts/map-maker/land-cover.ts';
import type { XY } from '../scripts/map-maker/types.ts';
it.each(['pass', 'cliff', 'valley', 'seam'])('holds every given height outside river beds on %s', name => {
  const m = madeUp(name), kept = preservation(m, ground(m), true);
  expect(kept.checked).toBeGreaterThan(100);
  expect(kept.maxChangeOutsideBeds).toBeLessThan(.05);
  expect(terrainTable(kept)).toContain('A bed rising downstream');
});
it('is the same whichever place is asked first', () => {
  const at: XY[] = [[18, 55], [1730, -640], [4025, 310]], a = ground(madeUp('pass')), b = ground(madeUp('pass'));
  const first = at.map(p => a.height(...p)), second = at.slice().reverse().map(p => b.height(...p)).reverse();
  expect(first).toEqual(second);
});
it('cuts valleys into a slope and leaves a plain level', () => {
  const rough = (name: string) => {
    const m = madeUp(name), g = ground(m);
    let most = 0;
    for (let i = 0; i < 400; i++) {
      const y = -1000 + i * 5, z = [y - 40, y, y + 40].map(v => g.height(3000, v));
      most = Math.max(most, Math.abs(z[0] - 2 * z[1] + z[2]));
    }
    return most;
  };
  expect(rough('pass')).toBeGreaterThan(2);
  expect(rough('plain')).toBeLessThan(.3);
});
it('goes through the given values, evenly between them', () => {
  const row = Float64Array.from([3, 7, 2, 9, 4, 4, 8]), c = through(row.slice());
  // At a point the spline is a sixth of its neighbours' weights and four of its own.
  for (let i = 1; i < row.length - 1; i++)
    expect((c[i - 1] + 4 * c[i] + c[i + 1]) / 6).toBeCloseTo(row[i], 6);
  const g = { west: 0, north: 30, cell: 10, rows: 4, cols: 4, values: [1, 5, 2, 8, 3, 9, 4, 1, 7, 7, 2, 6, 0, 3, 8, 5] };
  g.values.forEach((v, i) => expect(spline(g, i % 4 * 10, 30 - Math.floor(i / 4) * 10)).toBeCloseTo(v, 4));
});
it('lets a river only fall, with its bed under the water and dry land beside it', () => {
  const m = madeUp('valley'), g = ground(m), river = g.waters[0];
  river.levels.forEach((h, i) => expect(h).toBeLessThanOrEqual(i ? river.levels[i - 1] : Infinity));
  river.path.forEach((p, i) => {
    if (p[0] < -900 || p[0] > 8900)
      return;
    expect(g.height(...p)).toBeLessThan(river.levels[i] - .5);
    expect(g.water!(...p)).toBeCloseTo(river.levels[i], 1);
    // Never on a bank above the land: the ground thirty metres off is at least as high as the water.
    for (const side of [-30, 30])
      expect(g.height(p[0], p[1] + side)).toBeGreaterThan(river.levels[i] - .1);
  });
});
it('distinguishes a closed basin from connected sea', () => {
  const m = madeUp();
  m.grids = [{ rows: 3, cols: 3, north: 2, west: 0, cell: 1, values: [0, 1, 1, 1, -1, 1, 1, 1, 1] }];
  const water = ocean(m);
  expect(water([0, 2])).toBe(true);
  expect(water([1, 1])).toBe(false);
});
it('does not take the hills beyond a cut-out map for sea', () => {
  const m = madeUp('plain');
  // Land is drawn from y = 0 to 1000 only. South of it lies the sea, north of it the land goes on, 30 m high.
  m.grids[0].values = Float32Array.from(m.grids[0].values, (_, i) => 2000 - Math.floor(i / m.grids[0].cols) * 250 < 0 ? 0 : 30);
  m.features.push({ id: 'land', layer: 'coast', shape: 'Polygon', p: { kind: 'land' }, path: [[-1000, 0], [9000, 0], [9000, 1000], [-1000, 1000], [-1000, 0]] });
  const sea = ocean(m), g = ground(m);
  expect(sea([4000, -600])).toBe(true);
  expect(sea([4000, 500])).toBe(false);
  expect(sea([4000, 1500])).toBe(false);
  expect(g.height(4000, 1500)).toBeCloseTo(30, 0);
  expect(g.height(4000, -600)).toBeLessThan(0);
  expect(shoreline(m)).toHaveLength(1);
  expect(seaAreas(m, [-1000, -2000, 9000, 2000])[0].holes).toHaveLength(1);
});
it('draws squares of one cover as one outline with its holes', () => {
  const squares: [number, number][] = [];
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 9; j++)
      if (Math.abs(i - 4) > 1 || Math.abs(j - 4) > 1)
        squares.push([i, j]);
  const out = rings(squares, 40), size = (p: XY[]) => Math.abs(p.slice(1).reduce((s, b, i) => s + p[i][0] * b[1] - p[i][1] * b[0], 0) / 2);
  expect(out).toHaveLength(2);
  expect(size(out[0])).toBeGreaterThan(.97 * 360 ** 2);
  expect(size(out[1])).toBeLessThan(120 ** 2);
});
import { confluences } from '../scripts/map-maker/ground/river.ts';
it('gives two rivers one level where they touch, and neither climbs after it', () => {
  const side = { path: [[0, 300], [0, 200], [0, 100], [0, 0], [0, -100]] as XY[], fitted: [50, 40, 38, 37, 36], width: 6 }, main = { path: [[-200, 0], [-100, 0], [0, 0], [100, 0]] as XY[], fitted: [30, 29, 28, 27], width: 20 };
  confluences([side, main]);
  expect(side.fitted.slice(0, 3)).toEqual([50, 40, 38]);
  expect(side.fitted[3]).toBe(28);
  expect(side.fitted[4]).toBe(28);
  expect(main.fitted).toEqual([30, 29, 28, 27]);
});

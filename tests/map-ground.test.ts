import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { ground } from '../scripts/map-maker/ground/index.ts';
it.each(['a', 'b', 'c', 'd'])('holds samples and repeats %s', mode => {
  const g = ground(madeUp('pass'), mode), h = g.height(18, 55);
  expect(g.height(0, 0)).toBeCloseTo(120);
  expect(g.height(18, 55)).toBe(h);
});
import { hermite } from '../scripts/map-maker/ground/e.ts';
it('never overshoots a surveyed peak', () => {
  for (let i = 0; i <= 100; i++) {
    const h = hermite(10, 42, 15, 9, i / 100);
    expect(h).toBeGreaterThanOrEqual(15);
    expect(h).toBeLessThanOrEqual(42);
  }
});
import { preservation } from '../scripts/map-maker/ground/retention.ts';
it.each(['now', 'a', 'b', 'c', 'd', 'e'])('records river fall in %s', mode => {
  const m = madeUp('valley');
  expect(preservation(m, ground(m, mode)).rivers[0].id).toBe('water');
});
import { ocean, watershed } from '../scripts/map-maker/ground/drainage.ts';
import { plain } from '../scripts/map-maker/ground/now.ts';
it('distinguishes a closed basin from connected sea', () => {
  const m = madeUp();
  m.grids = [{ rows: 3, cols: 3, north: 2, west: 0, cell: 1, values: [0, 1, 1, 1, -1, 1, 1, 1, 1] }];
  const water = ocean(m);
  expect(water([0, 2])).toBe(true);
  expect(water([1, 1])).toBe(false);
});
it('routes tributaries independently of query order', () => {
  const m = madeUp('valley'), a = watershed(m, plain(m)), b = watershed(m, plain(m));
  a([30, 60]);
  b([120, 90]);
  expect(a([130, 100])).toBe(b([130, 100]));
});
import { compareTerrain, terrainTable } from '../scripts/map-maker/ground/comparison.ts';
it('reports survey counts for each requested reconstruction', () => {
  const m = madeUp('plain'), rows = compareTerrain(m, ['now', 'e'], true);
  expect(rows.map(r => r.checked)).toEqual([m.grids[0].values.length, m.grids[0].values.length]);
  expect(terrainTable(rows)).toContain('Change in fall');
});

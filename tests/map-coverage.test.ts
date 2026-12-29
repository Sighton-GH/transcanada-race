import { it, expect } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { checkMap } from '../scripts/map-maker/check-map.ts';
import { project } from '../scripts/map-maker/globe.ts';
it('finds a gap between coarse check locations', () => {
  const m = madeUp();
  m.grids = [{ west: 0, north: 0, cell: 1, rows: 1, cols: 3001, values: Float32Array.from({ length: 3001 }, (_, i) => i === 21 ? NaN : 10) }];
  expect(checkMap(m, 'b').counts.stop).toBeGreaterThan(0);
});
it('centres geographic lines', () => {
  const m = madeUp();
  m.meta.frame = { kind: 'globe' };
  m.features[0].path = [[-.01, 0], [.01, 0]];
  expect(project(m).features[0].path[0][0]).toBeCloseTo(-1113.19, 1);
});

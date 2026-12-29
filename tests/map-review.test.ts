import { it, expect } from 'vitest';
import { downstream } from '../scripts/map-maker/ground/river.ts';
import { even } from '../scripts/map-maker/design/line.ts';
import { within } from '../scripts/map-maker/design/smooth.ts';
import { anticipate } from '../scripts/map-maker/design/approach.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
it('shares local river error instead of propagating a low outlier', () => expect(downstream([10, 5, 7, 4])).toEqual([10, 6, 6, 4]));
it('steps evenly along a circle without cutting its bends', () => {
  const line = even(Array.from({ length: 40 }, (_, i) => [100 * Math.cos(i / 20), 100 * Math.sin(i / 20)]), 10);
  expect(line.every(p => Math.abs(Math.hypot(...p) - 100) < .02)).toBe(true);
  expect(Math.max(...line.slice(1).map((p, i) => Math.abs(Math.hypot(p[0] - line[i][0], p[1] - line[i][1]) - 10)))).toBeLessThan(.3);
});
it('finds the best values inside hard limits', () => {
  // A step of ten that may climb by one each time: the straight climb with the step in its middle.
  const n = 41, z = within(n, [{ row: [1], weight: () => 1, goal: i => i < 20 ? 0 : 10 }], [{ row: [-1, 1], lo: Array(n - 1).fill(-1), hi: Array(n - 1).fill(1), rho: 1 }], 2000);
  z.forEach((v, i) => expect(v).toBeCloseTo(Math.max(0, Math.min(10, i - 14.5)), 2));
});
it('approaches a restriction from both sides', () => {
  const m = madeUp(), a = design(m, plain(m), choices('now')).stations;
  a[50].speedKmh = 20;
  anticipate(a);
  expect(a[49].speedKmh).toBeLessThan(80);
  expect(a[51].speedKmh).toBeLessThan(80);
});

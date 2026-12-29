import { it, expect } from 'vitest';
import { downstream } from '../scripts/map-maker/ground/river.ts';
import { uniform } from '../scripts/map-maker/design/resample.ts';
import { anticipate } from '../scripts/map-maker/design/approach.ts';
import { design } from '../scripts/map-maker/design/now.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { plain } from '../scripts/map-maker/ground/now.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
it('shares local river error instead of propagating a low outlier', () => expect(downstream([10, 5, 7, 4])).toEqual([10, 6, 6, 4]));
it('keeps intermediate pins', () => expect(uniform([[0, 0], [16, 0], [33, 0]], new Set(['16,0']))).toContainEqual([16, 0]));
it('approaches a restriction from both sides', () => {
  const m = madeUp(), a = design(m, plain(m), choices('now')).stations;
  a[50].speedKmh = 20;
  anticipate(a);
  expect(a[49].speedKmh).toBeLessThan(80);
  expect(a[51].speedKmh).toBeLessThan(80);
});

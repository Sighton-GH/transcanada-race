import { it, expect } from 'vitest';
import { design, xy } from '../scripts/map-maker/design/now.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/now.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it.each(['a', 'b', 'c'])('pins both ends in %s', line => {
  const m = madeUp('pass'), a = design(m, plain(m), { ...choices('now'), line }).stations;
  expect(xy(a[0])).toEqual([0, 0]);
  expect(xy(a.at(-1)!)).toEqual([8000, 500]);
  expect(a.every(q => Number.isFinite(q.curvature))).toBe(true);
});

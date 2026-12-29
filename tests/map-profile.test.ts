import { it, expect } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/now.ts';
import { design } from '../scripts/map-maker/design/now.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it.each(['a', 'b', 'c'])('limits grade and bank %s', profile => {
  const m = madeUp('pass'), a = design(m, plain(m), { ...choices('now'), profile }).stations;
  expect(a.every((q, i) => Math.abs(q.fall) <= .06 && (!i || Math.abs(q.z - a[i - 1].z) <= .055 * (q.s - a[i - 1].s) + 1e-6))).toBe(true);
});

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
it.each(['a', 'b', 'c'])('pins an off-grid street crossing on national roads %s', line => {
  const m = madeUp();
  m.features[0].p.class = 'national';
  m.features.push({ id: 'cross', layer: 'streets', shape: 'LineString', path: [[517, -100], [517, 100]], p: { kind: 'minor' } });
  const rows = design(m, plain(m), { ...choices('now'), line }).stations;
  expect(rows.some(p => Math.abs(p.e - 517) < 1e-6 && Math.abs(p.n) < 1e-6)).toBe(true);
});

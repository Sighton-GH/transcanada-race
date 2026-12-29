import { it, expect } from 'vitest';
import { design, xy } from '../scripts/map-maker/design/road.ts';
import { radius } from '../scripts/map-maker/design/rules.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { choices } from '../scripts/map-maker/trials.ts';
const built = (name: string, change = (_: ReturnType<typeof madeUp>) => {}) => {
  const m = madeUp(name);
  change(m);
  return design(m, plain(m), choices('now'));
};
it('keeps both ends of the given road', () => {
  const a = built('pass').stations;
  expect(xy(a[0])).toEqual([0, 0]);
  expect(xy(a.at(-1)!)).toEqual([8000, 500]);
  expect(a.every(q => Number.isFinite(q.curvature))).toBe(true);
});
it('goes through a marked level crossing that is not on an even step', () => {
  const a = built('short', m => {
    m.features[0].p.class = 'national';
    m.features.push({ id: 'cross', layer: 'streets', shape: 'LineString', path: [[517, -100], [517, 100]], p: { kind: 'minor' } },
      { id: 'mark', layer: 'crossings', shape: 'Point', path: [[517, 0]], p: { kind: 'level' } });
  }).stations;
  expect(Math.min(...a.map(q => Math.hypot(q.e - 517, q.n)))).toBeLessThan(6);
  expect(a.every(q => Math.abs(q.n) < .05)).toBe(true);
});
it('turns a sharp corner into one even bend at the full speed, beside the house in the way', () => {
  const d = built('town'), a = d.stations;
  expect(Math.max(...a.map(q => Math.abs(q.curvature)))).toBeLessThan(1 / radius(80));
  expect(a.every(q => q.speedKmh === 80)).toBe(true);
  // One bend: the curvature climbs and falls once, with no wiggle.
  const turns = a.filter((q, i) => i > 1 && Math.sign(q.curvature) !== Math.sign(a[i - 1].curvature) && Math.abs(q.curvature) > 1e-4 && Math.abs(a[i - 1].curvature) > 1e-4);
  expect(turns).toHaveLength(0);
  expect(a.every(q => Math.abs(q.e - 3995) > 15 || Math.abs(q.n) > 15 + q.widthM / 2)).toBe(true);
});
it('opens hairpins as far as the strip allows and says how fast they are', () => {
  const d = built('pass'), low = Math.min(...d.stations.map(q => q.speedKmh));
  expect(d.stations.every(q => Math.abs(q.curvature) * radius(q.speedKmh) < 1.01)).toBe(true);
  expect(low).toBeGreaterThanOrEqual(50);
  expect(d.moved.mostM).toBeLessThan(165);
  expect(d.notes.some(n => n.what.startsWith('Bend for ' + low))).toBe(true);
});

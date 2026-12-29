import { it, expect } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { hit } from '../scripts/map-maker/geometry.ts';
const built = (name: string) => {
  const m = madeUp(name), g = plain(m);
  return { g, d: design(m, g) };
};
it.each(['short', 'cliff', 'town', 'plain'])('limits grade and bank on %s', name => {
  const a = built(name).d.stations;
  expect(a.every((q, i) => Math.abs(q.fall) <= .06 && (!i || Math.abs(q.z - a[i - 1].z) <= .055 * (q.s - a[i - 1].s) + 1e-3))).toBe(true);
});
it('follows land that climbs more than the class allows, and says so, instead of leaving it on a bridge', () => {
  const { g, d } = built('pass'), a = d.stations;
  const off = a.map(q => q.z - g.height(q.e, q.n));
  expect(Math.max(...off)).toBeLessThan(16);
  expect(off.filter(v => Math.abs(v) < 15).length).toBeGreaterThan(.9 * off.length);
  expect(a.every((q, i) => !i || Math.abs(q.z - a[i - 1].z) <= .11 * (q.s - a[i - 1].s) + 1e-3)).toBe(true);
  expect(d.notes.some(n => n.what.endsWith('% steep'))).toBe(true);
});
it('goes through a single ridge in a tunnel and not over it', () => {
  const { d } = built('ridge'), a = d.stations, tunnel = d.structures.filter(s => s.kind === 'tunnel');
  expect(tunnel).toHaveLength(1);
  expect(tunnel[0].to - tunnel[0].from).toBeGreaterThan(300);
  expect(tunnel[0].to - tunnel[0].from).toBeLessThan(800);
  expect(a.every((q, i) => !i || Math.abs(q.z - a[i - 1].z) <= .066 * (q.s - a[i - 1].s) + 1e-3)).toBe(true);
  expect(Math.max(...a.map(q => q.z))).toBeLessThan(70);
});
it.each(['pass', 'valley', 'cliff'])('keeps the sight over crests and the car on the road on %s', name => {
  const a = built(name).d.stations, r = { reaction: 2.5, braking: 3.4 };
  for (let i = 1; i < a.length - 1; i++) {
    const h = a[i].s - a[i - 1].s, bend = (a[i + 1].z - 2 * a[i].z + a[i - 1].z) / h ** 2, v = a[i].speedKmh;
    const sight = .278 * r.reaction * v + .039 * v * v / r.braking;
    expect(-bend * sight ** 2).toBeLessThan(6.58 * 1.05);
    // At 200 km/h the wheels still carry more than half of the weight.
    expect(1 + 55.6 ** 2 * bend / 9.81).toBeGreaterThan(.5);
  }
});
it('clears the river it crosses', () => {
  const { d } = built('valley'), m = madeUp('valley'), river = m.features.find(f => f.layer === 'water')!;
  let met = 0;
  d.stations.forEach((q, i, a) => {
    if (i && river.path.some((p, j) => j && hit([a[i - 1].e, a[i - 1].n], [q.e, q.n], river.path[j - 1], p))) {
      met++;
      expect(q.z - plain(m).height(q.e, q.n)).toBeGreaterThan(3);
    }
  });
  expect(met).toBe(2);
});
import { rampProfile, circle } from '../scripts/map-maker/cross/layout.ts';
it('fits a ramp by distance and closes the junction ring', () => {
  const m = madeUp('pass'), p = m.features[0].path[0];
  expect(rampProfile([[0, 0], [5, 0], [10, 0]], 0, 8)).toEqual([0, 4, 8]);
  const ring = circle('entry', p, 14, 3);
  expect(ring.path[0]).toEqual(ring.path.at(-1));
});

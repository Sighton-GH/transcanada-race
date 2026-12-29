import { separation } from '../cross/clearance.ts';
import { anticipate, climbing } from './approach.ts';
import { dynamic } from './profile-a.ts';
import { least } from './profile-b.ts';
import { spline } from './profile-c.ts';
import { rules, sight, transition, radius } from './rules.ts';
import { index, hit, clamp, dist } from '../geometry.ts';
import type { Atlas, Design, Ground, XY } from '../types.ts';
export function profile(m: Atlas, d: Design, g: Ground, mode: string) {
  if (mode === 'now')
    return;
  const a = d.stations, r = rules(m), grade = r.grade[d.class] ?? .1;
  anticipate(a);
  const lines = index(m.features.filter(f => f.id !== d.roadId && r.clearance[f.layer] && f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ f, a: f.path[i], b }))), t => [t.a, t.b], 200);
  const marks = index(m.features.filter(f => f.layer === 'crossings'), f => f.path);
  const grades = a.map(() => grade);
  const floor = a.map((q, i) => {
    if (!i)
      return -Infinity;
    const p: XY = [q.e, q.n], prev: XY = [a[i - 1].e, a[i - 1].n];
    let z = -Infinity;
    for (const t of lines([prev, p])) {
      const point = hit(prev, p, t.a, t.b);
      if (!point)
        continue;
      const mark = marks([point], 18).find(f => dist(f.path[0], point) < 18);
      const level = separation(d.class, t.f, mark) === 'level' && t.f.layer !== 'water';
      for (const sign of [-1, 1])
        for (let k = i; a[k] && Math.abs(a[k].s - q.s) < (level ? 35 : 55); k += sign)
          grades[k] = Math.min(grades[k], level ? .025 : .04);
      if (t.f.layer === 'water' || separation(d.class, t.f, mark) === 'over')
        z = Math.max(z, (t.f.p.levelM ?? g.height(q.e, q.n)) + (mark?.p.clearanceM ?? t.f.p.clearanceM ?? r.clearance[t.f.layer]) + 1);
    }
    return z;
  });
  const z = a.map((q, i) => Math.max(floor[i], q.z)), h = mode === 'a' ? dynamic(a, z, grade) : mode === 'b' ? least(z) : spline(a, z);
  const rate = a.map(q => r.bank / Math.max(40, transition(q.speedKmh, radius(q.speedKmh), r.jerk)));
  for (const [i, q] of a.entries())
    q.fall = -r.bank * clamp(q.curvature * radius(q.speedKmh, r.bank), -1, 1);
  for (let pass = 0; pass < 36; pass++) {
    for (let k = 1; k < a.length; k++) {
      const dir = pass % 2 ? -1 : 1, i = dir === 1 ? k : a.length - 1 - k, j = i - dir, ds = a[k].s - a[k - 1].s;
      const step = Math.abs(a[i].s - a[j].s), q = a[i];
      h[i] = Math.max(floor[i], clamp(h[i], h[j] - Math.min(grades[i], grades[j]) * step, h[j] + Math.min(grades[i], grades[j]) * step));
      q.fall = clamp(q.fall, a[j].fall - step * rate[i], a[j].fall + step * rate[i]);
      if (!i || i === a.length - 1 || !ds)
        continue;
      const l = q.s - a[i - 1].s, u = a[i + 1].s - q.s, S = sight(q.speedKmh, r);
      const mid = (h[i - 1] * u + h[i + 1] * l) / (u + l);
      const K = S * S / (h[i] > mid ? 658 : 120 + 3.5 * S);
      h[i] = Math.max(floor[i], clamp(h[i], mid - l * u / (200 * K), mid + l * u / (200 * K)));
    }
  }
  // Raise approaches to satisfy clearance without exceeding the maximum grade.
  for (let i = 1; i < a.length; i++)
    h[i] = Math.max(h[i], h[i - 1] - Math.min(grades[i], grades[i - 1]) * (a[i].s - a[i - 1].s));
  for (let i = a.length - 2; i >= 0; i--)
    h[i] = Math.max(h[i], h[i + 1] - Math.min(grades[i], grades[i + 1]) * (a[i + 1].s - a[i].s));
  for (const [i, q] of a.entries())
    q.z = h[i];
  climbing(d);
}

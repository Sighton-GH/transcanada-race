import type { Atlas, Design, Feature, XY, Note } from '../types.ts';
import { index, dist, nearest, hit, clamp } from '../geometry.ts';
import { rules } from '../design/rules.ts';
export function separation(kind: string, f: Feature, mark?: Feature) {
  if (f.layer === 'railways')
    return mark?.p.kind === 'under' ? 'under' : 'over';
  const limited = kind === 'motorway' || f.p.class === 'motorway';
  if (mark?.p.kind === 'under' || mark?.p.kind === 'over')
    return mark.p.kind as 'over' | 'under';
  if (f.p.bridge && f.p.bridge !== 'no')
    return 'under';
  if (f.p.tunnel && f.p.tunnel !== 'no')
    return 'over';
  if (limited)
    return f.layer === 'roads' || ['primary', 'secondary'].includes(f.p.kind) ? 'ramps' : 'under';
  return 'level';
}
export function clearance(m: Atlas, d: Design) {
  const notes: Note[] = [], a = d.stations, r = rules(m);
  const near = index(a.slice(1).map((q, i) => ({ a: a[i], b: q })), t => [[t.a.e, t.a.n], [t.b.e, t.b.n]], 160);
  const marks = index(m.features.filter(f => f.layer === 'crossings'), f => f.path);
  for (const f of m.features) {
    if (!['roads', 'railways', 'streets'].includes(f.layer) || f.id === d.roadId || f.p.highway?.endsWith('_link'))
      continue;
    let worst = Infinity, at = 0, limit = 0;
    for (let i = 1; i < f.path.length; i++) {
      const u = f.path[i - 1], v = f.path[i];
      for (const t of near([u, v])) {
        const p: XY = [t.a.e, t.a.n], q: XY = [t.b.e, t.b.n], point = hit(u, v, p, q);
        if (!point)
          continue;
        const mark = marks([point], 18).find(f => dist(f.path[0], point) < 18);
        const how = separation(d.class, f, mark);
        if (how === 'level')
          continue;
        const fraction = clamp(dist(p, point) / (dist(p, q) || 1)), z = t.a.z + fraction * (t.b.z - t.a.z);
        const h = f.p.heights;
        const other = h ? h[i - 1] + (h[i] - h[i - 1]) * dist(u, nearest(point, u, v)) / (dist(u, v) || 1) : NaN;
        const gap = Number.isFinite(other) ? (how === 'over' ? z - other : other - z) : -Infinity;
        if (gap < worst) {
          at = t.a.s + fraction * (t.b.s - t.a.s);
          worst = gap;
          limit = mark?.p.clearanceM ?? f.p.clearanceM ?? r.clearance[f.layer];
        }
      }
    }
    if (worst < limit)
      notes.push({
        level: 'stop', where: 'km ' + (at / 1000).toFixed(3), what: f.id + ' clearance ' + (Number.isFinite(worst) ? worst.toFixed(2) + ' m' : 'unknown'), why: 'Allow ' + limit + ' m and check approach levels'
      });
  }
  return notes;
}

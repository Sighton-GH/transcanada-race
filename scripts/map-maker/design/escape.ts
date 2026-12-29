import type { Atlas, Design, XY } from '../types.ts';
import { index, inside, nearest, dist } from '../geometry.ts';
// Search backwards from the end of each sustained descent for a clear tangent.
// A gravel bed first follows the fall of the road, then climbs at eight percent.
export function escapes(m: Atlas, d: Design) {
  const a = d.stations, features = m.features.slice();
  const near = index(features.filter(f => f.id !== d.roadId && ['water', 'roads', 'streets', 'buildings', 'railways'].includes(f.layer)), f => f.path);
  const highway = index(a.slice(1).map((q, i) => ({ path: [[q.e, q.n], [a[i].e, a[i].n]] as XY[], width: q.widthM })), x => x.path);
  for (const end of d.escapeEnds ?? []) {
    let made = false;
    for (let j = end; j > 0 && a[end].s - a[j].s < 450; j--) {
      const q = a[j];
      if (q.structure !== 'road')
        continue;
      const path: XY[] = [], heights: number[] = [];
      for (let k = 0; k <= 36; k++) {
        const t = k * 5, h = q.heading, b = (q.widthM / 2 + 12) * Math.sin(Math.min(1, t / 105) * Math.PI / 2) ** 2;
        const p: XY = [q.e + t * Math.sin(h) + b * Math.cos(h), q.n + t * Math.cos(h) - b * Math.sin(h)];
        if (near([p], 12).some(f => inside(p, f.path) && f.shape === 'Polygon' || f.path.some((w, i) => dist(p, i ? nearest(p, f.path[i - 1], w) : w) < 6 + (f.p.widthM ?? 6) / 2)) ||
          t > 85 && highway([p], 35).some(f => dist(p, nearest(p, f.path[0], f.path[1])) < f.width / 2 + 4))
          break;
        path.push(p);
        heights.push(q.z - .05 * t + .13 * (t <= 70 ? t * t / 140 : t - 35));
      }
      if (path.length !== 37)
        continue;
      features.push({
        id: 'escape-' + j, layer: 'streets', shape: 'LineString', path, p: { highway: 'service', kind: 'escape', surface: 'gravel', widthM: 5, oneway: 'yes', heights }
      });
      made = true;
      break;
    }
    d.notes.push({
      level: made ? 'note' : 'left-out', where: 'km ' + (a[end].s / 1000).toFixed(2), what: made ? 'Escape bed placed' : 'No clear escape bed', why: made ? 'Sustained descent' : 'Reserve a clear tangent near the foot of the grade'
    });
  }
  return { ...m, features };
}

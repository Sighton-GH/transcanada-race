import { separation } from './clearance.ts';
import { template } from './a.ts';
import { free } from './b.ts';
import { dense, xy } from '../design/now.ts';
import { rules } from '../design/rules.ts';
import type { Atlas, Design, Ground, Feature, XY } from '../types.ts';
import { hit, dist, index, inside, clamp, mix } from '../geometry.ts';
export function junctions(m: Atlas, d: Design, g: Ground, mode: string) {
  if (mode === 'now')
    return m;
  const r = rules(m), features = m.features.slice(), replace = new Map<Feature, Feature[]>();
  const lines = features.filter(f => ['streets', 'roads', 'railways'].includes(f.layer) && f.id !== d.roadId);
  const near = index(lines.flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, i, f }))), v => [v.a, v.b], 200);
  const obstacles = index(features.filter(f => f.layer === 'buildings' || f.layer === 'water'), f => f.path);
  const penalty = (p: XY) => obstacles([p]).some(f => inside(p, f.path)) ? 100000 : 0;
  const a = d.stations, seen = new Map<Feature, number>();
  let gather: {
    s: number;
    left: XY;
    right: XY;
  } | undefined;
  for (let i = 1; i < a.length; i++) {
    const u = xy(a[i - 1]), v = xy(a[i]), q = a[i];
    for (const t of near([u, v])) {
      const f = t.f, p = hit(u, v, t.a, t.b);
      if (!p || q.s - (seen.get(f) ?? -Infinity) < 15)
        continue;
      if (seen.has(f))
        d.notes.push({ level: 'note', where: f.id, what: 'Repeated crossing', why: 'Review combined height profile' });
      seen.set(f, q.s);
      const mark = features.find(o => o.layer === 'crossings' && dist(o.path[0], p) < 18);
      const major = f.layer === 'roads' || ['primary', 'secondary'].includes(f.p.kind);
      const minor = ['track', 'service', 'farm', 'lane'].includes(f.p.kind), limited = d.class === 'motorway' || f.p.class === 'motorway';
      const angleDeg = Math.acos(clamp(Math.abs((v[0] - u[0]) * (t.b[0] - t.a[0]) + (v[1] - u[1]) * (t.b[1] - t.a[1])) / (dist(u, v) * dist(t.a, t.b) || 1))) * 180 / Math.PI;
      const joined = limited && minor && !mark && gather && q.s - gather.s < 1500;
      const how = joined ? 'ends' : separation(d.class, f, mark);
      d.crossings.push({ s: q.s, other: f.id, how, angleDeg, from: mark ? 'given' : 'made' });
      const lateral = (side: number): XY => [p[0] + Math.cos(q.heading) * side, p[1] - Math.sin(q.heading) * side];
      const right = lateral(26), left = lateral(-26), first = dist(t.a, right) < dist(t.a, left);
      if (joined && gather) {
        const hub = gather;
        const routes = [f.path.slice(0, t.i + 1), f.path.slice(t.i + 1).reverse()];
        replace.set(f, routes.map((part, j) => {
          const side = Boolean(j) !== first;
          const end = side ? right : left, goal = side ? hub.right : hub.left;
          return { ...f, id: f.id + '-access-' + j, path: dense([...part, end, goal], 15), p: { ...f.p, highway: 'service', bridge: false } };
        }));
        continue;
      }
      if (limited && minor)
        gather = { s: q.s, left, right };
      const clearance = mark?.p.clearanceM ?? f.p.clearanceM ?? r.clearance[f.layer];
      const level = q.z + (how === 'level' ? 0 : (how === 'over' ? -1 : 1) * (clearance + 1));
      const path = dense([...f.path.slice(0, t.i + 1), how === 'level' ? v : p, ...f.path.slice(t.i + 1)], 10);
      const heights = path.map(w => { const h = g.height(...w), k = clamp((dist(w, p) - 22) / Math.max(100, Math.abs(h - level) * 24)); return level + (h - level) * k * k * (3 - 2 * k); });
      const road = {
        ...f, path, p: {
          ...f.p, heights, bridge: how === 'under' || how === 'ramps', tunnel: how === 'over', layer: how === 'level' ? 0 : how === 'over' ? -1 : 1, highway: minor ? 'track' : major ? 'secondary' : 'tertiary'
        }
      };
      replace.set(f, [road]);
      if (how !== 'ramps')
        continue;
      for (const side of [-1, 1])
        for (const dir of [-1, 1]) {
          let j = i;
          while (j > 0 && j < a.length - 1 && Math.abs(a[j].s - q.s) < q.speedKmh * 3.5)
            j += dir;
          const goal = side < 0 ? path[0] : path.at(-1)!;
          const end = path.reduce((prev, w) => dist(w, mix(p, goal, Math.min(1, 110 / (dist(p, goal) || 1)))) < dist(prev, mix(p, goal, Math.min(1, 110 / (dist(p, goal) || 1)))) ? w : prev);
          const curve = (mode === 'a' ? template : free)(xy(a[j]), end, p, penalty);
          const ramp = dense(dir < 0 ? curve : curve.reverse(), 8);
          const z = heights[path.indexOf(end)];
          features.push({
            id: f.id + '-ramp-' + dir + '-' + side, shape: 'LineString', layer: 'streets', path: ramp, p: {
              highway: 'motorway_link', oneway: 'yes', maxspeed: '40', heights: ramp.map((_, k) => {
                const t = dir < 0 ? k / (ramp.length - 1) : 1 - k / (ramp.length - 1);
                return a[j].z + (z - a[j].z) * t * t * (3 - 2 * t);
              })
            }
          });
        }
    }
  }
  return { ...m, features: features.flatMap(f => replace.get(f) ?? [f]) };
}

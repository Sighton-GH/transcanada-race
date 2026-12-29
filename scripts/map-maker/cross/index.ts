import { circle, frontage, loop, rampProfile } from './layout.ts';
import { separation } from './clearance.ts';
import { template } from './a.ts';
import { free } from './b.ts';
import { dense, xy } from '../design/road.ts';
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
    leftZ: number;
    rightZ: number;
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
      const repeated = replace.has(f);
      const joined = !repeated && limited && minor && !mark && gather && q.s - gather.s < 1500;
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
          const path = dense([...part.filter(w => dist(w, p) > 25), end, ...frontage(a, i, hub.s, side ? 1 : -1), goal], 15);
          path[path.length - 1] = goal;
          const heights = path.map(w => { const h = g.height(...w), z = side ? hub.rightZ : hub.leftZ, k = clamp(dist(w, goal) / Math.max(80, Math.abs(z - h) * 30)); return z + (h - z) * k * k * (3 - 2 * k); });
          if (path.some(penalty))
            d.notes.push({ level: 'stop', where: f.id, what: 'Obstructed access', why: 'Move the frontage road' });
          return {
            ...f, id: f.id + '-access-' + j, path, p: { ...f.p, heights, highway: 'service', bridge: false }
          };
        }));
        continue;
      }
      const clearance = mark?.p.clearanceM ?? f.p.clearanceM ?? r.clearance[f.layer];
      const level = q.z + (how === 'level' ? 0 : (how === 'over' ? -1 : 1) * (clearance + 1));
      const previous = replace.get(f)?.[0];
      const path = previous?.path ?? dense([...f.path.slice(0, t.i + 1), p, ...f.path.slice(t.i + 1)].filter((w, j, arr) => !j || dist(arr[j - 1], w) > .01), 10);
      const form = mark?.p.layout ?? f.p.junction ?? (how === 'level' ? (major ? 'turn' : 'stop') : Math.min(dist(path[0], p), dist(path.at(-1)!, p)) < 55 ? 'trumpet' : angleDeg < 55 ? 'partial-cloverleaf' : 'diamond');
      if (how === 'level') {
        if (form === 'roundabout')
          features.push(circle(f.id + '-circle-' + i, p, 16, q.z));
        for (let k = i; k >= 0 && q.s - a[k].s < 120; k--) {
          const w = a[k], ds = q.s - w.s;
          w.speedKmh = Math.min(w.speedKmh, form === 'roundabout' ? 25 : 60);
          if (form === 'turn') {
            w.widthM += 3.3 * clamp(Math.min(ds / 15, (120 - ds) / 55));
            if (ds >= 15 && ds <= 65)
              w.lanes++;
          }
        }
      }
      const heights = path.map((w, k0) => { const h = previous?.p.heights?.[k0] ?? g.height(...w), k = clamp((dist(w, p) - 22) / Math.max(100, Math.abs(h - level) * 24)); return level + (h - level) * k * k * (3 - 2 * k); });
      if (limited && minor) {
        const tie = (side: number) => {
          let best = Infinity, j = -1;
          const target = lateral(36 * side);
          for (const [k, w] of path.entries()) {
            const offset = (w[0] - p[0]) * Math.cos(q.heading) - (w[1] - p[1]) * Math.sin(q.heading);
            if (offset * side < 24)
              continue;
            const delta = dist(w, target);
            if (delta < best) {
              best = delta;
              j = k;
            }
          }
          return j;
        };
        const l = tie(-1), r = tie(1);
        gather = l < 0 || r < 0 ? undefined : { s: q.s, left: path[l], right: path[r], leftZ: heights[l], rightZ: heights[r] };
      }
      const road = {
        ...f, path, p: {
          ...f.p, control: form, heights, bridge: how === 'under' || how === 'ramps', tunnel: how === 'over', layer: how === 'level' ? 0 : how === 'over' ? -1 : 1, highway: minor ? 'track' : major ? 'secondary' : 'tertiary'
        }
      };
      replace.set(f, [road]);
      if (how !== 'ramps')
        continue;
      for (const side of [-1, 1])
        for (const dir of [-1, 1]) {
          if (form === 'half-diamond' && side < 0)
            continue;
          let j = i;
          while (j > 0 && j < a.length - 1 && Math.abs(a[j].s - q.s) < Math.max(140, (q.speedKmh / 3.6) ** 2 / (dir < 0 ? 3.4 : 2.5) + 80))
            j += dir;
          const goal = side < 0 ? path[0] : path.at(-1)!;
          const end = path.reduce((prev, w) => dist(w, mix(p, goal, Math.min(1, 110 / (dist(p, goal) || 1)))) < dist(prev, mix(p, goal, Math.min(1, 110 / (dist(p, goal) || 1)))) ? w : prev);
          const hook = (form === 'partial-cloverleaf' && dir === side) || (form === 'trumpet' && dir === 1 && side === 1);
          const bent = hook ? loop(xy(a[j]), end, p, 34) : [];
          const curve = bent.length && !bent.some(penalty) ? bent : (mode === 'a' ? template : free)(xy(a[j]), end, p, penalty);
          const ramp = dense(dir < 0 ? curve : curve.reverse(), 8);
          const z = heights[path.indexOf(end)];
          if (dir === 1 && form === 'roundabout')
            features.push(circle(f.id + '-circle-' + i + '-' + side, end, 14, z));
          if (ramp.some(penalty))
            d.notes.push({ level: 'stop', where: f.id, what: 'Obstructed ramp', why: 'Allow more room at the junction' });
          const speed = hook ? 30 : Math.min(60, Math.round(q.speedKmh * .6));
          features.push({
            id: f.id + '-ramp-' + i + '-' + dir + '-' + side, shape: 'LineString', layer: 'streets', path: ramp, p: {
              highway: 'motorway_link', oneway: 'yes', maxspeed: String(speed), layout: form, heights: dir < 0 ? rampProfile(ramp, a[j].z, z) : rampProfile(ramp, z, a[j].z)
            }
          });
        }
    }
  }
  return { ...m, features: features.flatMap(f => replace.get(f) ?? [f]) };
}

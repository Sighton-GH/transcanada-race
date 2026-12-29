import { clamp, dist, index, hit, inside } from '../geometry.ts';
import type { Atlas, Feature, Station, XY } from '../types.ts';
/**
 * Ramps between the made road and one that crosses it over a bridge. A quarter of the crossing is named by two signs: `a`
 * is 1 beyond the crossing, `b` is 1 on the right. People drive on the right. So in the quarters where a and b differ the
 * way out to the right leaves the made road, and the loop leads back onto it; in the other two it is the other way about.
 */
export interface Way { path: XY[]; kmh: number; kind: 'diagonal' | 'loop' | 'slip'; out: boolean; from: number; to: number; cost: number }
export interface Place {
  stations: Station[];
  /** Station of the crossing. */
  at: number;
  p: XY;
  /** The other road and which of its points is the crossing. */
  other: XY[];
  node: number;
}
const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
const point = (q: Station, side: number): XY => [q.e + Math.cos(q.heading) * side, q.n - Math.sin(q.heading) * side];
/** How far to the right of the made road a place lies, near this station. */
const beside = (q: Station, p: XY) => (p[0] - q.e) * Math.cos(q.heading) - (p[1] - q.n) * Math.sin(q.heading);
/** The point of the other road that lies this far to the side of the made one, on the side `b`. */
function meet({ stations, at, other, node }: Place, b: number, far: number) {
  const q = stations[at];
  for (const step of [1, -1])
    for (let k = node + step, last = 0; k >= 0 && k < other.length; k += step) {
      const off = beside(q, other[k]) * b;
      if (off < last - 1 || off < -1)
        break;
      last = off;
      if (off >= far)
        return k;
    }
  return -1;
}
/** A quick way up or down beside the road, ending square on the other road. */
export function diagonal(place: Place, a: number, b: number, far: number, kmh = 55): Way | undefined {
  const { stations, at, other } = place, end = meet(place, b, far);
  if (end < 0)
    return;
  const goal = other[end];
  // The station beside that point, then the one where the ramp parts from the road.
  let foot = at;
  for (let k = Math.max(0, at - 40); k <= Math.min(stations.length - 1, at + 40); k++)
    if (Math.hypot(stations[k].e - goal[0], stations[k].n - goal[1]) < Math.hypot(stations[foot].e - goal[0], stations[foot].n - goal[1]))
      foot = k;
  const off = Math.abs(beside(stations[foot], goal)), swing = Math.max(120, Math.PI * Math.sqrt(off * (kmh / 3.6) ** 2 / 2.2 / 2)), step = stations[1].s;
  const count = Math.round((swing + 40) / step), start = foot + a * count;
  if (start < 1 || start > stations.length - 2)
    return;
  const path: XY[] = [point(stations[start], 0)];
  for (let k = 1; k < count; k++)
    path.push(point(stations[start - a * k], b * off * smooth(k * step / swing)));
  path.push(goal);
  return { path, kmh, kind: 'diagonal', out: a !== b, from: start, to: end, cost: 0 };
}
/** Three quarters of a turn to the right, for what would be a turn to the left across the traffic. */
export function loop(place: Place, a: number, b: number, radius: number): Way | undefined {
  const { stations, at, other, p } = place, q = stations[at], far = meet(place, b, 45);
  if (far < 0)
    return;
  const u: XY = [Math.sin(q.heading) * a, Math.cos(q.heading) * a], l = dist(other[far], p), v: XY = [(other[far][0] - p[0]) / l, (other[far][1] - p[1]) / l];
  const half = Math.acos(clamp(u[0] * v[0] + u[1] * v[1], -1, 1)) / 2, reach = radius / Math.tan(half), step = stations[1].s;
  const start = at + a * Math.round(reach / step), sum = Math.hypot(u[0] + v[0], u[1] + v[1]);
  if (reach > 160 || start < 1 || start > stations.length - 2)
    return;
  const c: XY = [p[0] + (u[0] + v[0]) / sum * radius / Math.sin(half), p[1] + (u[1] + v[1]) / sum * radius / Math.sin(half)];
  let end = far;
  other.forEach((w, k) => { if (beside(q, w) * b > 8 && Math.abs(dist(w, p) - reach) < Math.abs(dist(other[end], p) - reach)) end = k; });
  const t0 = Math.atan2(p[1] + u[1] * reach - c[1], p[0] + u[0] * reach - c[0]), turn = (u[0] * v[1] - u[1] * v[0] > 0 ? 1 : -1) * (Math.PI + 2 * half);
  const n = Math.ceil(Math.abs(turn) * radius / 8), path = Array.from({ length: n + 1 }, (_, k): XY => [c[0] + radius * Math.cos(t0 + turn * k / n), c[1] + radius * Math.sin(t0 + turn * k / n)]);
  // Both ends meet the lines of the roads themselves, which bend a little.
  const from = point(stations[start], 0), to = other[end], first = path[0], last = path[n];
  for (let k = 0; k <= n; k++) {
    const x = (1 - smooth(k / 6)), y = 1 - smooth((n - k) / 6);
    path[k] = [path[k][0] + (from[0] - first[0]) * x + (to[0] - last[0]) * y, path[k][1] + (from[1] - first[1]) * x + (to[1] - last[1]) * y];
  }
  path[0] = from;
  path[n] = to;
  return { path, kmh: Math.round(3.6 * Math.sqrt(radius * 2.2) / 5) * 5, kind: 'loop', out: a === b, from: start, to: end, cost: 0 };
}
/** A wide turn to the right round the outside of a loop, from one motorway to the other. */
export function slip(place: Place, a: number, b: number, far: number, round: number): Way | undefined {
  const { stations, at, other, node } = place, step = stations[1].s, start = at + a * Math.round(far / step), first = meet(place, b, 12);
  if (first < 0 || start < 1 || start > stations.length - 2)
    return;
  const way = Math.sign(first - node);
  let end = node, run = 0;
  while (other[end + way] && run < far)
    run += dist(other[end], other[end += way]);
  if (run < far * .9)
    return;
  const s = stations[start], P = point(s, 0), t: XY = [-Math.sin(s.heading) * a, -Math.cos(s.heading) * a], S = other[end], back = other[end - way], l = dist(back, S);
  const Q: XY = [P[0] + t[0] * round, P[1] + t[1] * round], T: XY = [S[0] + (back[0] - S[0]) / l * round, S[1] + (back[1] - S[1]) / l * round], n = Math.ceil(far * 1.6 / 8);
  const path = Array.from({ length: n + 1 }, (_, k): XY => {
    const h = k / n, i = 1 - h;
    return [0, 1].map(c => i ** 3 * P[c] + 3 * i * i * h * Q[c] + 3 * i * h * h * T[c] + h ** 3 * S[c]) as XY;
  });
  return { path, kmh: 60, kind: 'slip', out: a !== b, from: start, to: end, cost: 0 };
}
/** What a ramp would cost at a place: its length, houses in its way, and above all water, rails and other roads. */
export function appraise(m: Atlas, own: Set<string>) {
  const areas = index(m.features.filter(f => f.shape === 'Polygon' && ['buildings', 'water'].includes(f.layer)), f => f.path, 150);
  const lines = index(m.features.filter(f => f.shape === 'LineString' && !own.has(f.id) && ['roads', 'streets', 'railways', 'water'].includes(f.layer)).flatMap(f => f.path.slice(1).map((b, i) => ({ f, a: f.path[i], b }))), t => [t.a, t.b], 150);
  return (way: Way) => {
    const hits = new Set<Feature>();
    let length = 0;
    way.path.forEach((p, i) => {
      for (const f of areas([p], 7))
        if (inside(p, f.path) || i && f.path.some((q, j) => j && hit(way.path[i - 1], p, f.path[j - 1], q)))
          hits.add(f);
      if (i) {
        length += dist(way.path[i - 1], p);
        for (const t of lines([way.path[i - 1], p]))
          if (hit(way.path[i - 1], p, t.a, t.b))
            hits.add(t.f);
      }
    });
    let cost = length / 100;
    for (const f of hits)
      cost += f.layer === 'buildings' ? 1.5 : f.layer === 'streets' ? 4 : 40;
    return { cost, blocked: [...hits].some(f => !['buildings', 'streets'].includes(f.layer)) };
  };
}

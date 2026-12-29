import { anticipate, climbing } from './approach.ts';
import { supports } from './support.ts';
import { levels } from './profile.ts';
import { lay } from './line.ts';
import { radius } from './rules.ts';
import { speeds, type Atlas, type XY, type Ground, type Design, type Station, type Note, type Feature, type Props } from '../types.ts';
import { mix, dist, clamp, index, nearest } from '../geometry.ts';
export const xy = (p: Station): XY => [p.e, p.n];
export function dense(path: XY[], step: number) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.ceil(dist(a, b) / step);
    for (let j = 1; j <= n; j++)
      out.push(mix(a, b, j / n));
  }
  return out;
}
/** The part of the road that is built, with the heights that the map gives for it. */
function wanted(road: Feature, spec: Props) {
  const path: XY[] = [], heights: number[] = [], given = road.p.heights?.length === road.path.length ? road.p.heights as number[] : undefined;
  let at = 0;
  for (let i = 1; i < road.path.length; i++) {
    const a = road.path[i - 1], b = road.path[i], length = dist(a, b);
    const start = clamp(((spec.fromM ?? 0) - at) / length), end = clamp(((spec.toM ?? Infinity) - at) / length);
    const add = (t: number) => {
      path.push(mix(a, b, t));
      heights.push(given ? given[i - 1] + (given[i] - given[i - 1]) * t : NaN);
    };
    if (end > start) {
      if (!path.length)
        add(start);
      add(end);
    }
    at += length;
  }
  if (path.length < 2)
    throw Error('Empty road interval');
  return { path, heights };
}
/** The nearest place on the given line: how far off, and the height the map gives there. */
function beside(path: XY[], heights: number[]) {
  const parts = path.slice(1).map((b, i) => ({ a: path[i], b, i })), near = index(parts, v => [v.a, v.b], 300);
  return (p: XY) => {
    let off = Infinity, z = NaN;
    for (const reach of [200, 2000, 1e7]) {
      for (const { a, b, i } of near([p], reach)) {
        const q = nearest(p, a, b), d = dist(p, q);
        if (d < off) {
          off = d;
          z = heights[i] + (heights[i + 1] - heights[i]) * dist(a, q) / (dist(a, b) || 1);
        }
      }
      if (off <= reach)
        break;
    }
    return { off, z };
  };
}
export function design(m: Atlas, g: Ground): Design {
  const spec = m.meta.build[0], road = m.features.find(f => f.id === spec.road && f.layer === 'roads')!, p = road.p;
  const { path, heights } = wanted(road, spec), lanes = 2 * (p.lanesEachWay ?? 1), speedKmh = p.designSpeedKmh ?? p.speedKmh ?? speeds[p.class] ?? 50;
  // The game counts the paved edge beside the outer lines to a road's width, and finds the lanes from it: 3.6 m each and 1.8 m more.
  const widthM = clamp((p.widthM ?? 3.7 * lanes) + 1.6, 3.6 * lanes + .6, 3.6 * lanes + 3);
  const notes: Note[] = [], marks = m.features.filter(f => f.layer === 'crossings' && f.p.kind === 'level' && (!f.p.road || f.p.road === road.id)).map(f => f.path[0]);
  const line = lay(m, g, road, path, speedKmh, marks, notes), given = line.map(beside(path, heights));
  let s = 0;
  const stations: Station[] = line.map(([e, n], i) => {
    const a = line[Math.max(i - 1, 0)], b = line[Math.min(i + 1, line.length - 1)];
    s += dist(a, line[i]);
    const turn = Math.atan2(b[0] - e, b[1] - n) - Math.atan2(e - a[0], n - a[1]);
    const curvature = i && i < line.length - 1 ? 2 * Math.sin(turn) / (dist(a, b) || 1) : 0;
    let speed = speedKmh;
    while (speed > 10 && radius(speed) * Math.abs(curvature) > 1)
      speed -= 5;
    return { s, e, n, z: 0, heading: Math.atan2(b[0] - a[0], b[1] - a[1]), curvature, fall: 0, widthM, lanes, speedKmh: speed, structure: 'road' };
  });
  const most = given.reduce((best, v, i) => v.off > given[best].off ? i : best, 0);
  const d: Design = {
    roadId: road.id, class: Object.hasOwn(speeds, p.class) ? p.class : 'local', stations, structures: [], crossings: [], moved: { mostM: given[most].off, atS: stations[most].s }, notes
  };
  for (let i = 1, from = 0; i <= stations.length; i++) {
    const v = stations[from].speedKmh;
    if (stations[i]?.speedKmh === v)
      continue;
    if (v < speedKmh)
      notes.push({ level: 'made', where: 'km ' + (stations[from].s / 1000).toFixed(2) + ' to ' + (stations[i - 1].s / 1000).toFixed(2), what: 'Bend for ' + v + ' km/h', why: 'No room for the ' + Math.round(radius(speedKmh)) + ' m radius that ' + speedKmh + ' km/h needs' });
    from = i;
  }
  anticipate(stations);
  levels(m, d, g, i => given[i].z);
  climbing(d);
  supports(m, d, g);
  return d;
}

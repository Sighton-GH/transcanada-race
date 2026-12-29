import { grow } from './a.ts';
import { grid } from './b.ts';
import { layered } from './c.ts';
import { hit, index, mix, dist, nearest, inside } from '../geometry.ts';
import type { Atlas, Ground, Design, Feature, XY } from '../types.ts';
import { xy } from '../design/road.ts';
export function overlap(a: XY[], b: XY[]) {
  return inside(a[0], b) || inside(b[0], a) || a.some((p, i) => i && b.some((q, j) => j && hit(a[i - 1], p, b[j - 1], q)));
}
export function towns(m: Atlas, g: Ground, d: Design, mode: string, settle = true) {
  if (mode === 'now')
    return m;
  const features = m.features.filter(f => f.layer !== 'buildings'), houses = m.features.filter(f => f.layer === 'buildings');
  const nearby = index(houses, f => f.path, 100);
  if (settle)
    for (const town of m.features.filter(f => f.layer === 'places' && (f.p.population > 0 || f.shape === 'Polygon'))) {
      const x = town.path.reduce((s, p) => s + p[0], 0) / town.path.length, y = town.path.reduce((s, p) => s + p[1], 0) / town.path.length;
      if (nearby([[x, y]], 200).length)
        continue;
      const n = Math.max(120, Math.min(1000, Math.sqrt(town.p.population ?? 400) * 8)), z = (u: number, v: number) => g.height(x + u, y + v);
      const roads = mode === 'a' ? grow(n) : mode === 'b' ? grid(n, z) : layered(n, z);
      const centre: XY = [x, y];
      const through = d.stations.reduce((b, q) => dist(centre, xy(q)) < dist(centre, xy(b)) ? q : b);
      const c = Math.cos(through.heading), sn = Math.sin(through.heading);
      const project = ([u, v]: XY): XY => [x + c * u + sn * v, y - sn * u + c * v];
      if (d.class !== 'motorway' && dist(centre, xy(through)) > n && dist(centre, xy(through)) < 2 * n) {
        const start = project([Math.sign((through.e - x) * c - (through.n - y) * sn) * n, 0]);
        features.push({ layer: 'streets', id: town.id + '-approach', shape: 'LineString', p: { kind: 'tertiary' }, path: [start, xy(through)] });
      }
      let seq = 0, school = false;
      const square: XY[] = [[12, 8], [38, 8], [38, 32], [12, 32], [12, 8]];
      const plaza = square.map(project);
      if (plaza.every(p => town.shape !== 'Polygon' || inside(p, town.path)) && dist(centre, xy(through)) > 55) {
        features.push({ layer: 'land-use', id: town.id + '-square', shape: 'Polygon', p: { use: 'recreation_ground', place: 'square' }, path: plaza });
      }
      for (const line of roads) {
        const path = line.map(project);
        features.push({
          layer: 'streets', id: town.id + '-street-' + seq++, shape: 'LineString', p: { kind: seq === 1 ? 'tertiary' : 'residential', widthM: seq === 1 ? 9 : 6 }, path
        });
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1], b = path[i], angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
          for (let s = 12; s < dist(a, b); s += 24)
            for (const side of [-1, 1]) {
              const [u, v] = mix(a, b, s / dist(a, b));
              const e = u - side * 18 * Math.sin(angle), h = v + side * 18 * Math.cos(angle);
              if (town.shape === 'Polygon' && !inside([e, h], town.path))
                continue;
              const use = !school && Math.hypot(e - x, h - y) < n * .5 ? 'school' : Math.hypot(e - x, h - y) > n * .9 ? 'farm' : 'house';
              if (use === 'school')
                school = true;
              houses.push({
                layer: 'buildings', id: town.id + '-plot-' + seq++, shape: 'Polygon', p: { use }, path: [[e - 6, h - 7], [e + 6, h - 7], [e + 6, h + 7], [e - 6, h + 7], [e - 6, h - 7]]
              });
            }
        }
      }
    }
  const linear = features.filter(f => ['water', 'streets', 'railways', 'roads', 'coast'].includes(f.layer) && f.id !== d.roadId);
  const segments = index([...linear.map(f => ({ path: f.path, width: (f.p.widthM ?? 8) / 2 })), { path: d.stations.map(xy), width: 9 }].flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, width: f.width }))), t => [t.a, t.b], 100);
  const water = index(linear.filter(f => f.layer === 'water' && f.shape === 'Polygon'), f => f.path, 200);
  const placed = new Map<string, XY[][]>();
  function keys(path: XY[]) {
    const xx = path.map(p => p[0]), yy = path.map(p => p[1]), out: string[] = [];
    for (let i = Math.floor(Math.min(...xx) / 50); i <= Math.floor(Math.max(...xx) / 50); i++)
      for (let j = Math.floor(Math.min(...yy) / 50); j <= Math.floor(Math.max(...yy) / 50); j++)
        out.push(i + ',' + j);
    return out;
  }
  const squares = index(features.filter(f => f.p.place === 'square'), f => f.path);
  function free(path: XY[]) {
    if (path.some(p => ['sea', 'river', 'lake'].includes(g.cover(...p))) || squares(path).some(f => overlap(f.path, path)))
      return false;
    if (keys(path).some(k => placed.get(k)?.some(b => overlap(path, b))) || water(path).some(f => overlap(f.path, path)))
      return false;
    return !segments(path, 30).some(({ a, b, width }) => inside(a, path) || path.some((p, i) => dist(p, nearest(p, a, b)) < width + 1 || i && (hit(path[i - 1], p, a, b) || dist(a, nearest(a, path[i - 1], p)) < width + 1)));
  }
  for (const house of houses) {
    const path = house.path, centre = mix(path[0], path[Math.floor(path.length / 2)], .5);
    const attempts = [path];
    for (const [x, y] of [[8, 0], [-8, 0], [0, 8], [0, -8]])
      attempts.push(path.map(([u, v]): XY => [u + x, v + y]));
    attempts.push(path.map(([u, v]): XY => [centre[0] + v - centre[1], centre[1] - u + centre[0]]), path.map(p => mix(p, centre, .25)));
    const i = attempts.findIndex(free);
    if (i !== 0)
      d.notes.push({
        level: i < 0 ? 'left-out' : 'made', where: house.id, what: i < 0 ? 'No safe plot' : i < 5 ? 'Moved' : i === 5 ? 'Rotated' : 'Reduced footprint', why: 'Clear roads, rail, water and earlier plots'
      });
    if (i < 0)
      continue;
    const fitted = attempts[i];
    for (const k of keys(fitted)) {
      if (!placed.has(k))
        placed.set(k, []);
      placed.get(k)!.push(fitted);
    }
    features.push({ ...house, path: fitted });
  }
  return { ...m, features };
}

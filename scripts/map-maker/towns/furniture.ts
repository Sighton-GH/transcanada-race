import type { Atlas, Design, Ground, XY, Feature, Props } from '../types.ts';
import { xy } from '../design/road.ts';
import { index, mix, dist, inside, nearest, hit } from '../geometry.ts';
interface Item {
  group: string;
  tags: Props;
  path: XY[];
}
export function furniture(m: Atlas, d: Design, g: Ground) {
  const out: Item[] = [];
  const sides = m.features.filter(f => f.layer === 'streets' && !f.p.bridge && !f.p.highway?.endsWith('_link'));
  const through: Feature = {
    id: d.roadId, layer: 'roads', path: d.stations.map(xy), shape: 'LineString', p: { widthM: Math.max(...d.stations.map(q => q.widthM)) + 6 }
  };
  const all = [
    through, ...m.features.filter(f => f.id !== d.roadId && ['streets', 'roads', 'railways', 'water', 'buildings', 'coast'].includes(f.layer))
  ];
  const near = index(all.flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, f, width: (f.p.widthM ?? (f.layer === 'water' ? 12 : 6)) / 2 }))), t => [t.a, t.b]);
  const polygons = index(all.filter(f => f.shape === 'Polygon'), f => f.path);
  function clear(a: XY, b: XY, omit?: Feature) {
    if (!Number.isFinite(g.cellM(...a)) || !Number.isFinite(g.cellM(...b)))
      return false;
    if (polygons([a, b]).some(f => f !== omit && f.p.kind !== 'land' && (inside(a, f.path) || inside(b, f.path))))
      return false;
    return !near([a, b], 30).some(t => t.f !== omit && (hit(a, b, t.a, t.b) || dist(a, nearest(a, t.a, t.b)) <= t.width + .5 || dist(b, nearest(b, t.a, t.b)) <= t.width + .5 || dist(t.a, nearest(t.a, a, b)) <= t.width + .5 || dist(t.b, nearest(t.b, a, b)) <= t.width + .5));
  }
  const used = new Map<string, XY[]>();
  function mark(q: XY, tags: Props) {
    if (!clear(q, q))
      return;
    const x = Math.floor(q[0] / 6), y = Math.floor(q[1] / 6), key = x + ',' + y;
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        if (used.get(i + ',' + j)?.some(v => dist(v, q) < 5))
          return;
    if (!used.has(key))
      used.set(key, []);
    used.get(key)!.push(q);
    out.push({ group: 'points', tags, path: [q] });
  }
  // Lamps stand where people live, wires run along the roads between farms and villages. A field track has neither.
  const houses = index(m.features.filter(f => f.layer === 'buildings'), f => [f.path[0]], 80), lived = (p: XY) => houses([p], 60).length >= 3;
  const wired = (f: Feature) => ['secondary', 'tertiary', 'unclassified', 'residential'].includes(f.p.kind) && dist(f.path[0], f.path.at(-1)!) > 150;
  const spacing = Math.max(18, m.styles[0]?.road?.lampSpacingM ?? 40);
  for (const f of sides) {
    let at = 0, next = 15, previous: XY | undefined, k = 0;
    for (let i = 1; i < f.path.length; i++) {
      const a = f.path[i - 1], b = f.path[i], length = dist(a, b);
      if (!length)
        continue;
      for (; next < at + length; next += spacing) {
        const p = mix(a, b, (next - at) / length), normal = (w: number): XY => [p[0] + (b[1] - a[1]) * w / length, p[1] - (b[0] - a[0]) * w / length];
        const w = (f.p.widthM ?? 6) / 2 + 2;
        if (!['track', 'service', 'farm'].includes(f.p.kind) && m.styles[0]?.road?.lamps !== 'none' && lived(p))
          mark(normal(k % 2 ? -w : w), { highway: k % 14 === 13 ? 'bus_stop' : 'street_lamp' });
        const pole = normal(-w - 2);
        if (previous && clear(previous, pole) && m.styles[0]?.road?.poles !== 'none' && wired(f))
          out.push({ group: 'wires', tags: { power: 'minor_line' }, path: [previous, pole] });
        previous = pole;
        k++;
      }
      at += length;
    }
  }
  for (const f of m.features) {
    if (f.layer === 'railways' && f.p.station)
      mark([f.path[0][0] + 10, f.path[0][1]], { railway: 'station', name: f.p.station });
    if (f.layer === 'land-use' && ['pasture', 'meadow', 'orchard'].includes(f.p.use))
      for (let j = 1; j < f.path.length; j++) {
        const a = f.path[j - 1], b = f.path[j];
        if (clear(a, b))
          out.push({ group: 'barriers', tags: { barrier: 'fence', fence_type: 'wire' }, path: [a, b] });
      }
    if (f.layer !== 'buildings')
      continue;
    const p = f.path[0];
    let best = 36, drive: XY[] = [];
    for (const t of near([p], 36)) {
      if (t.f.layer !== 'streets' || t.f.p.bridge || t.f.p.highway?.endsWith('_link'))
        continue;
      const end = nearest(p, t.a, t.b), length = dist(p, end);
      if (length < best && length > t.width + 4 && clear(mix(p, end, .1), mix(end, p, (t.width + 1) / length), f)) {
        best = length;
        drive = [p, end];
      }
    }
    if (drive.length)
      out.push({ group: 'streets', tags: { highway: 'service', service: 'driveway' }, path: drive });
  }
  return out;
}

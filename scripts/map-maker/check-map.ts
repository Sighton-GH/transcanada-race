import { traverse, swath } from './coverage.ts';
import { covers, speeds, type Atlas, type Note, type XY } from './types.ts';
import { sample, hit, inside, index, dist, mix, nearest } from './geometry.ts';
export function checkMap(m: Atlas, coverage = 'b') {
  const notes = m.notes.slice(), { meta, features } = m;
  const say = (level: Note['level'], where: string, what: string, why: string) => notes.push({ level, where, what, why });
  if (meta.schema !== 'tcr-map/1' || meta.frame?.unit !== 'm')
    say('stop', 'map', 'Unknown format or unit', 'Use tcr-map/1 and metres');
  if (!meta.build?.length)
    say('stop', 'map', 'No road selected', 'Add a build entry');
  for (const b of meta.build ?? [])
    if (!features.some(f => f.layer === 'roads' && f.id === b.road))
      say('stop', 'roads', b.road + ' missing', 'Match the road id');
  if (meta.frame?.sunLatitude == null)
    say('default', 'sun', 'Missing latitude', 'Using 15 degrees north');
  if (!meta.choices?.traffic)
    say('default', 'traffic', 'No vehicle list', 'Choose vehicles before release');
  if (!m.cover.length && !features.some(f => f.layer === 'cover'))
    say('default', 'cover', 'No land cover', 'Using grassland');
  for (const f of features)
    if (!['roads', 'streets', 'crossings', 'buildings', 'places', 'railways', 'water', 'coast', 'cover', 'land-use'].includes(f.layer))
      say('left-out', f.id, 'Unknown layer ' + f.layer, 'Use a listed layer name');
  for (const s of m.styles)
    for (const k of ['climate', 'plants', 'buildings', 'signs', 'traffic'])
      if (s[k] == null)
        say('default', s.id, 'No ' + k, 'Using fallback style');
  if (meta.frame?.axes && meta.frame.axes !== 'east-north')
    say('stop', 'frame', 'Unexpected axis order', 'Use east-north in metres');
  if (meta.frame?.kind !== 'flat')
    say('stop', 'frame', 'Unknown frame', 'Choose flat or globe');
  if ((meta.frame?.lon == null) !== (meta.frame?.lat == null))
    say('stop', 'frame', 'Incomplete origin', 'Set both latitude and longitude');
  const z = ([x, y]: XY) => m.grids.map(g => sample(g, x, y)).find(Number.isFinite) ?? NaN;
  const marks = index(features.filter(v => v.layer === 'crossings'), v => v.path);
  const lines = features.filter(f => f.shape === 'LineString'), shapes = new Map<string, string>();
  const segments = lines.flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, i, f })));
  const near = index(segments, s => [s.a, s.b], 300), seen = new Set<string>(), partners = new Set<string>();
  for (const f of features) {
    const { path, id, p, layer, shape } = f;
    if (shapes.has(layer) && shapes.get(layer) !== shape)
      say('note', id, 'Mixed shapes in ' + layer, 'Check the geometry type');
    shapes.set(layer, shape);
    if (layer === 'cover' && !covers.includes(p.cover))
      say('default', id, 'Unknown cover ' + p.cover, 'Use grassland');
    if (layer === 'roads') {
      if (p.heights && p.heights.length !== path.length)
        say('note', id, 'Height count differs from road vertices', 'Supply one height per vertex');
      if (p.speedKmh != null && (!Number.isFinite(p.speedKmh) || p.speedKmh <= 0))
        say('stop', id, 'Invalid speed', 'Use positive km/h');
      if (meta.build?.some((b: any) => b.road === id) && coverage !== 'now')
        notes.push(...(coverage === 'a' ? swath : traverse)(m, f));
      if (p.lanesEachWay != null && (!Number.isInteger(p.lanesEachWay) || p.lanesEachWay < 1 || p.lanesEachWay > 12))
        say('stop', id, 'Invalid number of lanes', 'Use a positive whole number per direction');
      if (shape !== 'LineString' || path.length < 2 || !path.some(q => dist(q, path[0]) > .01))
        say('stop', id, 'No length', 'Draw at least two distinct points');
      if (!Object.hasOwn(speeds, p.class))
        say('default', id, 'Unknown class', 'Using local');
      if (!p.speedKmh)
        say('default', id, 'No speed', 'Using ' + (speeds[p.class] ?? 50) + ' km/h');
      if (p.speedKmh > 250 || p.widthM > 100 || p.widthM <= 0 && p.widthM != null)
        say('stop', id, 'Implausible width or speed', 'Use metres and km/h');
    }
  }
  for (const seg of segments) {
    const { a, b, i, f } = seg, { id, layer, path, p } = f, len = dist(a, b), where = id + ' point ' + (i + 1);
    const key = [String(a), String(b)].sort().join('|');
    if (!len || seen.has(key))
      say('note', where, 'Repeated segment', 'Merge duplicate points or lines');
    seen.add(key);
    if (layer === 'water' && z(b) > z(a) + .1)
      say('note', where, 'River rises ' + (z(b) - z(a)).toFixed(1) + ' m', 'Check flow direction and row order');
    if (layer === 'roads' || layer === 'streets') {
      if (len > 2000000) {
        say('stop', where, 'More than 2000 km', 'Check units');
        continue;
      }
      const steps = Math.max(1, Math.ceil(len / 50));
      for (let j = 0; j <= steps; j++)
        if (!Number.isFinite(z(mix(a, b, j / steps)))) {
          say(meta.build?.some((v: any) => v.road === id) ? 'stop' : 'left-out', where, 'Missing ground at ' + Math.round(j * len / steps) + ' m', 'Extend the height grid');
          break;
        }
      if (i && len) {
        const c = path[i - 1], area = Math.abs((a[0] - c[0]) * (b[1] - a[1]) - (a[1] - c[1]) * (b[0] - a[0]));
        const r = dist(c, a) * len * dist(c, b) / (2 * area);
        if (r < (p.speedKmh ?? speeds[p.class] ?? 30) ** 2 / 25)
          say('note', where, 'Tight radius ' + Math.round(r) + ' m', 'Round the bend or lower speed');
      }
      if (layer === 'streets')
        for (const q of [a, b])
          if ((q === path[0] || q === path.at(-1)) && near([q], 5).some(t => t.f !== f && dist(q, nearest(q, t.a, t.b)) > .05 && dist(q, nearest(q, t.a, t.b)) < 5))
            say('note', where, 'Gap under 5 m', 'Snap street ends together');
    }
    if (layer !== 'roads')
      continue;
    for (const t of near([a, b])) {
      if (t.f === f && t.i <= i + 1)
        continue;
      const q = hit(a, b, t.a, t.b);
      if (!q)
        continue;
      partners.add(t.f.id);
      partners.add(id);
      if (!p.bridge && !t.f.p.bridge && !p.tunnel && !t.f.p.tunnel && !marks([q], 15).some(v => dist(q, v.path[0]) < 15))
        say(t.f === f ? 'stop' : 'made', where, 'Crosses ' + t.f.id, 'Specify a bridge or junction');
    }
  }
  for (const f of lines)
    if (f.p.bridge && !partners.has(f.id))
      say('note', f.id, 'Unpaired bridge', 'Check the other road or river');
  const houses = features.filter(f => f.layer === 'buildings'), around = index(houses, h => h.path);
  for (const h of houses) {
    if (near(h.path, 12).some(t => ['roads', 'streets'].includes(t.f.layer) && (inside(t.a, h.path) || h.path.some((q, i) => dist(q, nearest(q, t.a, t.b)) < (t.f.p.widthM ?? 11) / 2 || i && hit(h.path[i - 1], q, t.a, t.b)))))
      say('made', h.id, 'House on road', 'Move footprint');
    for (const v of around(h.path))
      if (v.id < h.id && (h.path.some(q => inside(q, v.path)) || v.path.some(q => inside(q, h.path))))
        say('made', h.id, 'Overlaps ' + v.id, 'Separate footprints');
  }
  const order = ['stop', 'left-out', 'default', 'made', 'note'];
  notes.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return {
    notes, counts: {
      stop: notes.filter(n => n.level === "stop").length, given: features.length, ...Object.fromEntries(order.map(k => [k, notes.filter(n => n.level === k).length]))
    }
  };
}

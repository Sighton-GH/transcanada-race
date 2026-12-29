import { relations } from './osm-relations.ts';
import type { Props, XY } from './types.ts';
import { routePath, metricSpeed, type Link } from './osm-path.ts';
import { dist, hit, index, mix, nearest } from './geometry.ts';
function attrs(s: string) {
  const a: Props = {};
  for (const m of s.matchAll(/([\w:]+)\s*=\s*(['"])(.*?)\2/g))
    a[m[1]] = m[3].replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&apos;', "'");
  return a;
}
export function elements(s: string): Props[] {
  if (!s.trimStart().startsWith('<'))
    return JSON.parse(s).elements;
  return Array.from(s.matchAll(/<(node|way|relation)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g), m => {
    const body = m[3] ?? '', tags: Props = {};
    for (const t of body.matchAll(/<tag\b([^>]*)>/g)) {
      const a = attrs(t[1]);
      tags[a.k] = a.v;
    }
    return {
      type: m[1], ...attrs(m[2]), tags, members: Array.from(body.matchAll(/<member\b([^>]*)>/g), v => attrs(v[1])), nodes: Array.from(body.matchAll(/<nd\b([^>]*)>/g), n => attrs(n[1]).ref)
    };
  });
}
/** Ways that carry cars. Footpaths, cycle ways and roads that are only planned are no roads here. */
const paths = ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'bridleway', 'corridor', 'proposed', 'construction', 'platform', 'elevator', 'raceway', 'razed', 'abandoned'];
const classes: Record<string, string> = { motorway: 'motorway', trunk: 'national', primary: 'national', secondary: 'regional', tertiary: 'local', unclassified: 'local', residential: 'local', track: 'track' };
const on = (v?: string) => v != null && v !== 'no';
interface Piece {
  ids: string[];
  tags: Props;
  way: string;
}
/** Ways that go on in one another, end to end, become one line again: a mapper cuts a street at every bridge and change of speed. */
function join(pieces: Piece[], keep: Set<string>) {
  const ends = new Map<string, Piece[]>(), degree = new Map<string, number>(), gone = new Set<Piece>();
  for (const v of pieces) {
    v.ids.forEach((id, i) => degree.set(id, (degree.get(id) ?? 0) + (i && i < v.ids.length - 1 ? 2 : 1)));
    for (const id of new Set([v.ids[0], v.ids.at(-1)!]))
      ends.set(id, [...ends.get(id) ?? [], v]);
  }
  for (const [id, two] of ends) {
    const [a, b] = two.filter(v => !gone.has(v));
    if (!a || !b || a === b || degree.get(id) !== 2 || keep.has(id) || a.tags.highway !== b.tags.highway || on(a.tags.oneway) !== on(b.tags.oneway))
      continue;
    const turn = on(a.tags.oneway) ? a.ids[0] === id : a.ids[0] === id && b.ids.at(-1) !== id, [u, v] = turn ? [b, a] : [a, b];
    const first = u.ids.at(-1) === id ? u.ids : on(u.tags.oneway) ? undefined : [...u.ids].reverse(), second = v.ids[0] === id ? v.ids : on(v.tags.oneway) ? undefined : [...v.ids].reverse();
    if (!first || !second || first.at(-1) !== second[0])
      continue;
    a.ids = [...first, ...second.slice(1)];
    a.tags = { ...b.tags, ...a.tags };
    gone.add(b);
    for (const end of new Set([b.ids[0], b.ids.at(-1)!]))
      if (end !== id)
        ends.set(end, (ends.get(end) ?? []).map(w => w === b ? a : w));
  }
  return pieces.filter(v => !gone.has(v));
}
export function osm(s: string, ref: string, from: XY, to: XY, project: (p: XY) => XY) {
  const list = elements(s), nodes = new Map<string, XY>(), unknown: string[] = [], layers: Record<string, Props[]> = { roads: [] }, dropped = new Map<string, number>();
  const count = (what: string) => dropped.set(what, (dropped.get(what) ?? 0) + 1);
  for (const e of list) {
    if (e.type === 'node' && e.lat != null)
      nodes.set(String(e.id), project([+e.lon, +e.lat]));
    // Overpass can write the places of the points into the way itself.
    if (e.type === 'way' && e.geometry)
      e.geometry.forEach((g: Props | null, i: number) => {
        if (g && !nodes.has(String(e.nodes[i])))
          nodes.set(String(e.nodes[i]), project([+g.lon, +g.lat]));
      });
  }
  const { named, consumed, turns } = relations(list, nodes, layers, unknown, ref);
  const numbered = (t: Props) => t.ref?.split(/;\s*/).some((v: string) => v === ref || !/[a-z]/i.test(ref) && v.split(' ').at(-1) === ref);
  const graph = new Map<string, Link[]>(), roads: Piece[] = [];
  for (const e of list) {
    const t = e.tags ?? {};
    if (e.type === 'relation' || e.type === 'node' && !t.place)
      continue;
    const ids: string[] = e.type === 'node' ? [String(e.id)] : (e.nodes ?? []).map(String), path = ids.map(id => nodes.get(id)!);
    if (!path.length || path.some(p => !p)) {
      unknown.push('incomplete ' + e.id);
      continue;
    }
    if (t.highway) {
      if (paths.includes(t.highway) || t.area === 'yes' || path.length < 2) {
        count('highway=' + t.highway);
        continue;
      }
      const way = String(e.id), own = named.has(way) || !!numbered(t);
      roads.push({ ids, tags: t, way });
      for (const id of ids)
        if (!graph.has(id))
          graph.set(id, []);
      const direction = t.oneway ?? (t.highway === 'motorway' || t.junction === 'roundabout' ? 'yes' : 'no');
      for (let i = 1; i < ids.length; i++) {
        const a = ids[i - 1], b = ids[i];
        if (direction !== '-1')
          graph.get(a)!.push({ to: b, tags: t, way, own });
        if (!['yes', 'true', '1'].includes(direction))
          graph.get(b)!.push({ to: a, tags: t, way, own });
      }
      continue;
    }
    if (consumed.has(String(e.id)) && !t.railway && !t.waterway)
      continue;
    const layer = t.building ? 'buildings' : t.railway ? 'railways' : t.waterway || t.natural === 'water' ? 'water' : t.place ? 'places' : t.landuse ? 'land-use' : t.natural ? 'cover' : null;
    if (!layer) {
      count(Object.keys(t).filter(k => !/^(source|name|note|created_by)/.test(k)).slice(0, 1).map(k => k + '=' + t[k])[0] ?? 'no tags');
      continue;
    }
    const type = path.length === 1 ? 'Point' : ids[0] === ids.at(-1) ? 'Polygon' : 'LineString';
    // An open shoreline or tree row encloses nothing. Without an outline of the land, the sea lies where the heights are at zero.
    if (type === 'LineString' && !['railways', 'water'].includes(layer) || layer === 'railways' && !['rail', 'light_rail', 'narrow_gauge'].includes(t.railway) || t.natural === 'coastline') {
      count(layer === 'railways' ? 'railway=' + t.railway : t.natural ? 'natural=' + t.natural : layer + ' that are not closed');
      continue;
    }
    (layers[layer] ??= []).push({
      type: 'Feature', properties: {
        ...t, id: e.type + e.id, kind: t.waterway ?? t.place ?? t.water ?? 'lake', cover: t.natural === 'wood' ? 'broadleaf-forest' : t.natural, use: t.landuse ?? (t.building === 'yes' ? 'house' : t.building), widthM: parseFloat(t.width) || undefined, levels: parseFloat(t['building:levels']) || undefined, population: Number(t.population) || undefined
      }, geometry: { type, coordinates: type === 'Polygon' ? [path] : type === 'Point' ? path[0] : path }
    });
  }
  const result = routePath(nodes, graph, project(from), project(to), turns);
  const line = result.ids.map(id => nodes.get(id)!), side = (a: string, b: string) => a < b ? a + ' ' + b : b + ' ' + a, used = new Set(result.ids.slice(1).map((id, i) => side(result.ids[i], id)));
  // The other half of a divided road runs beside it against the traffic. Both halves become one road in the middle.
  const near = index(line.slice(1).map((b, i) => ({ a: line[i], b, i })), v => [v.a, v.b], 200), half: { a: XY; b: XY }[] = [], opposite = new Set<string>(), partner = new Set<string>();
  for (const v of roads)
    if (v.tags.highway.endsWith('_link') === false && (named.has(v.way) || numbered(v.tags)))
      for (let i = 1; i < v.ids.length; i++) {
        const a = nodes.get(v.ids[i - 1])!, b = nodes.get(v.ids[i])!, p = mix(a, b, .5), key = side(v.ids[i - 1], v.ids[i]);
        if (used.has(key) || !dist(a, b))
          continue;
        if (near([p], 90).some(t => dist(p, nearest(p, t.a, t.b)) < 90 && (t.b[0] - t.a[0]) * (b[0] - a[0]) + (t.b[1] - t.a[1]) * (b[1] - a[1]) < -.7 * dist(a, b) * dist(t.a, t.b))) {
          half.push({ a, b });
          opposite.add(key);
          partner.add(v.ids[i - 1]).add(v.ids[i]);
        }
      }
  const beside = index(half, v => [v.a, v.b], 200), at = [0];
  line.forEach((p, i) => i && at.push(at[i - 1] + dist(line[i - 1], p)));
  const shift = line.map((p, i): XY => {
    let best = 90, to: XY = [0, 0];
    const u = line[Math.max(0, i - 1)], v = line[Math.min(line.length - 1, i + 1)];
    for (const t of beside([p], 90)) {
      const q = nearest(p, t.a, t.b);
      if (dist(p, q) < best && (v[0] - u[0]) * (t.b[0] - t.a[0]) + (v[1] - u[1]) * (t.b[1] - t.a[1]) < 0) {
        best = dist(p, q);
        to = [(q[0] - p[0]) / 2, (q[1] - p[1]) / 2];
      }
    }
    return to;
  });
  // Where the halves part or meet, the middle comes over slowly.
  const middle = line.map((p, i): XY => {
    let x = 0, y = 0, sum = 0;
    for (let j = i; j >= 0 && at[i] - at[j] < 120; j--) {
      const w = 1 - (at[i] - at[j]) / 120;
      x += shift[j][0] * w;
      y += shift[j][1] * w;
      sum += w;
    }
    for (let j = i + 1; j < line.length && at[j] - at[i] < 120; j++) {
      const w = 1 - (at[j] - at[i]) / 120;
      x += shift[j][0] * w;
      y += shift[j][1] * w;
      sum += w;
    }
    return [p[0] + x / sum, p[1] + y / sum];
  });
  if (half.length)
    unknown.push('The two halves of the divided road, ' + (half.reduce((s, v) => s + dist(v.a, v.b), 0) / 1000).toFixed(1) + ' km, are one road in the middle');
  // What meets either half meets the middle.
  const place = new Map(result.ids.map((id, i) => [id, middle[i]])), centre = index(middle.slice(1).map((b, i) => ({ a: middle[i], b })), v => [v.a, v.b], 200);
  for (const id of partner)
    if (!place.has(id)) {
      const p = nodes.get(id)!, found = centre([p], 90).map(t => nearest(p, t.a, t.b)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (found)
        place.set(id, found);
    }
  // Which road is above where two cross, from the ways as they were drawn, and where they meet on the level.
  const marks: Props[] = [], tagsAt = result.links.map(l => l.tags), segments = index(line.slice(1).map((b, i) => ({ a: line[i], b, i })), v => [v.a, v.b], 200), level = new Set<string>();
  const mark = (kind: string, p: XY, other: string) => marks.push({ type: 'Feature', properties: { id: 'crossing-' + marks.length, kind, road: 'main', other }, geometry: { type: 'Point', coordinates: p } });
  const centred = (p: XY) => centre([p], 90).map(t => nearest(p, t.a, t.b)).sort((a, b) => dist(a, p) - dist(b, p))[0] ?? p;
  const rest: Piece[] = [];
  for (const v of roads) {
    let run: string[] = [];
    const flush = () => {
      if (run.length > 1)
        rest.push({ ids: run, tags: v.tags, way: v.way });
      run = [];
    };
    for (let i = 1; i < v.ids.length; i++) {
      const key = side(v.ids[i - 1], v.ids[i]);
      if (used.has(key) || opposite.has(key)) {
        flush();
        continue;
      }
      if (!run.length)
        run.push(v.ids[i - 1]);
      run.push(v.ids[i]);
      const a = nodes.get(v.ids[i - 1])!, b = nodes.get(v.ids[i])!;
      for (const t of segments([a, b])) {
        const p = hit(a, b, t.a, t.b);
        if (!p || result.ids.includes(v.ids[i - 1]) || result.ids.includes(v.ids[i]))
          continue;
        const mine = tagsAt[t.i], above = (Number(mine.layer) || (on(mine.bridge) ? 1 : on(mine.tunnel) ? -1 : 0)) - (Number(v.tags.layer) || (on(v.tags.bridge) ? 1 : on(v.tags.tunnel) ? -1 : 0));
        if (above)
          mark(above > 0 ? 'over' : 'under', centred(p), 'street-' + v.way);
      }
    }
    flush();
  }
  const degree = new Map<string, Set<string>>();
  for (const v of rest)
    for (const id of v.ids)
      if (place.has(id) && !v.tags.highway.endsWith('_link'))
        degree.set(id, (degree.get(id) ?? new Set()).add(v.way));
  for (const id of degree.keys())
    if (!level.has(String(place.get(id)))) {
      level.add(String(place.get(id)));
      mark('level', place.get(id)!, 'streets');
    }
  for (const v of join(rest, new Set(place.keys()))) {
    const path = v.ids.map(id => place.get(id) ?? nodes.get(id)!).filter((p, i, all) => !i || dist(p, all[i - 1]) > .05), tags = Object.fromEntries(Object.entries(v.tags).filter(([k]) => !['bridge', 'tunnel', 'layer'].includes(k)));
    if (path.length > 1)
      (layers.streets ??= []).push({
        type: 'Feature', properties: { ...tags, id: 'street-' + v.way + (v.ids[0] === v.ids.at(-1) ? '-ring' : '-' + v.ids[0]), kind: v.tags.highway, lanes: Number(v.tags.lanes) || undefined, widthM: parseFloat(v.tags.width) || undefined }, geometry: { type: 'LineString', coordinates: path }
      });
  }
  if (marks.length)
    layers.crossings = marks;
  // The road has one class, speed and number of lanes in this form: those of its greatest length.
  const most = (value: (t: Props) => unknown) => {
    const sum = new Map<unknown, number>();
    result.links.forEach((l, i) => { const v = value(l.tags); if (v != null && v !== '') sum.set(v, (sum.get(v) ?? 0) + at[i + 1] - at[i]); });
    return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  layers.roads.push({
    type: 'Feature', properties: {
      id: 'main', ref, name: most(t => t.name), class: most(t => classes[t.highway]) ?? 'local', speedKmh: most(t => metricSpeed(t.maxspeed)), lanesEachWay: most(t => {
        const n = Number(t.lanes);
        return n > 0 ? Math.max(1, on(t.oneway) || t.highway === 'motorway' ? n : Math.floor(n / 2)) : undefined;
      })
    }, geometry: { type: 'LineString', coordinates: middle }
  });
  const other = result.links.reduce((sum, l, i) => l.own ? sum : sum + at[i + 1] - at[i], 0);
  if (other)
    unknown.push((other / 1000).toFixed(2) + ' km run over ways without the number ' + ref);
  unknown.push(...[...dropped].sort((a, b) => b[1] - a[1]).map(([k, n]) => n + ' left out: ' + k));
  return { layers, unknown, road: 'main', licences: ['© OpenStreetMap contributors, ODbL 1.0'] };
}

import { relations } from './osm-relations.ts';
import type { Props, XY } from './types.ts';
import { routePath, type Link } from './osm-path.ts';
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
export function osm(s: string, ref: string, from: XY, to: XY, project: (p: XY) => XY, mode = "a") {
  const list = elements(s), nodes = new Map<string, XY>(), unknown: string[] = [], layers: Record<string, Props[]> = { roads: [] };
  const graph = new Map<string, Link[]>(), source: {
    ids: string[];
    tags: Props;
    way: string;
  }[] = [];
  for (const e of list)
    if (e.type === 'node')
      nodes.set(String(e.id), project([+e.lon, +e.lat]));
  const { named, consumed, turns } = relations(list, nodes, layers, unknown, ref);
  for (const e of list) {
    const t = e.tags ?? {};
    if (e.type === 'relation') {
      continue;
    }
    if (e.type === 'node' && !t.place)
      continue;
    const ids: string[] = e.type === 'node' ? [String(e.id)] : (e.nodes ?? []).map(String);
    const path = ids.map(id => nodes.get(id)!);
    if (!path.length || path.some(p => !p)) {
      unknown.push('incomplete ' + e.id);
      continue;
    }
    if (t.highway && (named.has(String(e.id)) || t.ref?.split(/;\s*/).includes(ref))) {
      const way = String(e.id);
      source.push({ ids, tags: t, way });
      for (const id of ids)
        if (!graph.has(id))
          graph.set(id, []);
      const direction = mode === 'now' ? 'no' : t.oneway ?? (t.highway === 'motorway' || t.junction === 'roundabout' ? 'yes' : 'no');
      for (let i = 1; i < ids.length; i++) {
        const a = ids[i - 1], b = ids[i];
        if (direction !== '-1')
          graph.get(a)!.push({ to: b, tags: t, way });
        if (!['yes', 'true', '1'].includes(direction))
          graph.get(b)!.push({ to: a, tags: t, way });
      }
      continue;
    }
    if (consumed.has(String(e.id)) && !t.highway && !t.railway && !t.waterway)
      continue;
    const layer = t.highway ? 'streets' : t.building ? 'buildings' : t.railway ? 'railways' : t.waterway || t.natural === 'water' ? 'water' : t.place ? 'places' : t.landuse ? 'land-use' : t.natural === 'coastline' ? 'coast' : t.natural ? 'cover' : null;
    if (!layer) {
      unknown.push('unmapped ' + e.id);
      continue;
    }
    const type = path.length === 1 ? 'Point' : ids[0] === ids.at(-1) && !t.highway ? 'Polygon' : 'LineString';
    (layers[layer] ??= []).push({
      type: 'Feature', properties: {
        ...t, id: e.type + e.id, kind: t.highway ?? t.waterway ?? t.place ?? t.water ?? (layer === 'coast' ? 'land' : 'lake'), cover: t.natural === 'wood' ? 'broadleaf-forest' : t.natural, use: t.landuse ?? t.building, widthM: parseFloat(t.width) || undefined, population: Number(t.population) || undefined
      }, geometry: { type, coordinates: type === 'Polygon' ? [path] : type === 'Point' ? path[0] : path }
    });
  }
  const result = routePath(nodes, graph, project(from), project(to), mode, turns);
  const used = new Set(result.links.map((link, i) => JSON.stringify([link.way, ...result.ids.slice(i, i + 2).sort()])));
  for (const { ids, tags, way } of source) {
    let run: string[] = [];
    function flush() {
      if (run.length > 1) {
        const id = 'branch-' + way + '-' + run[0];
        (layers.streets ??= []).push({
          type: 'Feature', properties: { ...tags, id, kind: tags.highway }, geometry: { type: 'LineString', coordinates: run.map(v => nodes.get(v)) }
        });
        unknown.push(id + ' kept as side road');
      }
      run = [];
    }
    for (let i = 1; i < ids.length; i++) {
      if (used.has(JSON.stringify([way, ...ids.slice(i - 1, i + 1).sort()]))) {
        flush();
        continue;
      }
      if (!run.length)
        run.push(ids[i - 1]);
      run.push(ids[i]);
    }
    flush();
  }
  const t = result.links[0].tags;
  const speed = parseFloat(t.maxspeed);
  const properties = {
    id: 'main', ref, name: t.name, class: t.highway === 'motorway' ? 'motorway' : 'national', speedKmh: speed > 0 ? Math.round(speed * (String(t.maxspeed).includes('mph') ? 1.609344 : 1)) : undefined
  };
  layers.roads.push({
    type: 'Feature', properties, geometry: { type: 'LineString', coordinates: result.ids.map(id => nodes.get(id)) }
  });
  unknown.push('Road attributes taken from the first selected way. Routing trial ' + mode);
  return { layers, unknown, road: 'main', licences: ['© OpenStreetMap contributors, ODbL 1.0'] };
}

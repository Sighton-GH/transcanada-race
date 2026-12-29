import { inside } from './geometry.ts';
import { furniture } from './towns/furniture.ts';
import { gzipSync } from 'node:zlib';
import type { Plan } from './write-leg.ts';
import type { Atlas, Design, Ground, XY, Props } from './types.ts';
import { gameCrop } from './warm.ts';
import { bytes, type Save } from './write-package.ts';
import { xy } from './design/road.ts';
import { coverAreas, coverTags } from './land-cover.ts';
import { seaAreas } from './ground/coast.ts';
export function ribbon(path: XY[], width: number) {
  function side(k: number) {
    return path.map(([x, y], i): XY => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], h = Math.atan2(b[0] - a[0], b[1] - a[1]);
      return [x + k * Math.cos(h) * width / 2, y - k * Math.sin(h) * width / 2];
    });
  }
  const left = side(-1);
  return [...left, ...side(1).reverse(), left[0]];
}
export function writeLand(m: Atlas, g: Ground, d: Design, { spec, parts, geo }: Plan, save: Save, mode = 'now') {
  const cfg = spec.generator, groups: Record<string, unknown[]> = { land: [], water: [], streets: [], buildings: [], points: [], rail: [], power: [], wires: [], barriers: [] };
  let serial = 0;
  function add(group: string, tags: Props, path: XY[], holes: XY[][] = []) {
    const outlines = [path, ...holes].map(ring => {
      let a = 0, b = 0;
      const steps = ring.flatMap(q => { const p = geo(q), u = Math.round(p.lat * 1e6), v = Math.round(p.lon * 1e6), pair = [u - a, v - b]; a = u; b = v; return pair; });
      return steps;
    });
    groups[group].push(['w' + (++serial), tags, outlines, ...(holes.length ? ['o' + 'i'.repeat(holes.length)] : [])]);
  }
  // The sea as far as it is drawn from this road, and the land's own cover under everything that the map draws.
  const xs = d.stations.map(q => q.e), ys = d.stations.map(q => q.n), far = 6000;
  for (const { path, holes } of seaAreas(m, [Math.min(...xs) - far, Math.min(...ys) - far, Math.max(...xs) + far, Math.max(...ys) + far]))
    add('land', { natural: 'water', water: 'sea' }, path, holes);
  for (const { cover, path, holes } of coverAreas(m, g, d))
    add('land', coverTags(cover)!, path, holes);
  const ids = new Map<string, number>();
  function way(id: number, tags: Props, path: XY[], heights?: number[]) {
    return {
      id, tags, nodes: path.map(q => {
        const k = String(q);
        if (!ids.has(k))
          ids.set(k, ids.size + 1);
        return ids.get(k);
      }),
      points: path.map((q, i) => { const p = geo(q, heights?.[i] ?? g.height(...q)); return [p.lat, p.lon, p.height]; })
    };
  }
  const ways = [way(1, { highway: 'primary', ref: d.roadId }, d.stations.map(xy), d.stations.map(q => q.z))];
  for (const { id, layer, p, path, shape, holes } of m.features) {
    const name = p.name;
    if (layer === 'water') {
      const width = p.widthM ?? Math.max(6, Math.sqrt(p.flowM3s ?? 0) * 3);
      if (shape === 'LineString' && width < 5) {
        add('water', { waterway: 'stream', width: String(width), name }, path);
        continue;
      }
      if (shape === 'LineString')
        add('land', { natural: 'sand' }, ribbon(path, width + Math.min(12, width * .28)), [ribbon(path, width)]);
      add('land', { natural: 'water', water: p.kind ?? 'river', name }, shape === 'LineString' ? ribbon(path, width) : path, holes);
    }
    else if (layer === 'roads' || layer === 'streets') {
      if (id === d.roadId)
        continue;
      const tags = {
        surface: p.surface, junction: p.junction, lanes: p.lanes?.toString(), oneway: p.oneway, maxspeed: p.maxspeed, highway: p.highway ?? p.kind ?? 'secondary', name, bridge: p.bridge && p.bridge !== 'no' ? 'yes' : undefined, tunnel: p.tunnel && p.tunnel !== 'no' ? 'yes' : undefined, layer: String(p.layer ?? 0), width: p.widthM?.toString()
      };
      add('streets', tags, path);
      ways.push(way(ways.length + 1, tags, path, p.heights));
    }
    else if (layer === 'buildings')
      add('buildings', { building: p.use ?? 'house', 'building:levels': String(p.levels ?? 2), name }, path, holes);
    else if (layer === 'railways') {
      add('land', { landuse: 'railway' }, ribbon(path, p.widthM ?? 6));
      add('rail', { railway: p.mode ?? 'rail' }, path);
    }
    else if (layer === 'places')
      add('points', { place: p.kind ?? 'town', name }, [path[0]]);
    else if (layer === 'land-use' || layer === 'cover') {
      const style = m.styles.find(s => !s.ring || inside(path[0], s.ring));
      const kinds = Object.keys(style?.crops ?? {}).filter(k => style!.crops[k] > 0);
      let pick = (serial * .61803398875 % 1) * kinds.reduce((v, k) => v + style!.crops[k], 0);
      const crop = (p.crop && gameCrop(p.crop)) ?? (p.use === 'farmland' || p.cover === 'farmland' ? kinds.map(gameCrop).find((_, i) => (pick -= style!.crops[kinds[i]]) <= 0) : undefined);
      add('land', {
        ...(p.use ? { landuse: p.use } : coverTags(p.cover)), crop, place: p.place, direction: String(p.rowBearing ?? p.bearing ?? 0)
      }, path, holes);
    }
  }
  for (const item of furniture(m, d, g, mode))
    add(item.group, item.tags, item.path);
  save(cfg.extract, bytes({ schema: 'tcr-surroundings/1', source: ['map'], made: spec.checked, groups }));
  const land = Object.fromEntries(parts.map((rows, i) => [spec.legs[i].routeId, rows.filter((_, j) => j % 20 === 0).map(q => g.height(q.e, q.n))]));
  save(cfg.roads, gzipSync(bytes({ ways, nodes: [], land })));
}

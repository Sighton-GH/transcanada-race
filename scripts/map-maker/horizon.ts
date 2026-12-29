import { extend } from './ground/edge.ts';
import { ribbon } from './write-land.ts';
import { gzipSync } from 'node:zlib';
import { bytes, sha, type Save } from './write-package.ts';
import type { Atlas, Ground, XY, Design } from './types.ts';
import type { Plan } from './write-leg.ts';
import { clamp } from './geometry.ts';
const rad = Math.PI / 180;
import { forward } from './projection.ts';
export { forward };
export function pack(h: Int32Array, cover: Uint8Array) {
  const n = h.length, b = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const x = i % 257, y = i >= 257, guess = x && y ? h[i - 1] + h[i - 257] - h[i - 258] : x ? h[i - 1] : y ? h[i - 257] : 0;
    const d = h[i] - guess, v = d < 0 ? -2 * d - 1 : 2 * d;
    b[i] = v & 255;
    b[i + n] = v >> 8;
    b[i + 2 * n] = cover[i];
  }
  return gzipSync(b, { level: 9 });
}
export interface Extent {
  anchor: {
    lat: number;
    lon: number;
  };
  mid: {
    e: number;
    n: number;
  };
  far: string[];
  near: string[];
}
export function extent(m: Atlas, d: Design, plan: Plan): Extent {
  const origin = plan.geo([0, 0]), mid = d.stations[Math.floor(d.stations.length / 2)];
  const anchor = m.meta.frame.lon == null ? plan.spec.frameOrigin : origin;
  const far = new Set<string>(), near = new Set<string>();
  for (let i = 0; i < d.stations.length; i += 150) {
    const q = d.stations[i], { lon, lat } = plan.geo([q.e, q.n]), cos = Math.max(.1, Math.cos(lat * rad));
    function include(set: Set<string>, x: number, y: number, u: number, v: number) {
      for (let j = Math.floor(y - v); j <= y + v; j++)
        for (let k = Math.floor(x - u); k <= x + u; k++)
          set.add(k + ',' + j);
    }
    include(far, lon / .75, lat / .5, 1.34 / cos, 2);
    include(near, (lon + 180) / 360 * 1024, (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) * 512, .83 / cos, .83 / cos);
  }
  return { anchor, mid, far: [...far], near: [...near] };
}
export function terrainTiles(m: Atlas, g: Ground, { anchor, mid, far, near }: Extent, emit: Save) {
  const extrapolate = extend(m), snowLine = m.styles[0]?.climate?.snowLineM?.summer ?? Infinity;
  let invented = 0;
  const sample = (lon: number, lat: number) => {
    const p = forward(lon, lat, anchor);
    if (m.meta.frame.lon == null) {
      p[0] += mid.e;
      p[1] += mid.n;
    }
    let h = g.height(...p);
    if (!Number.isFinite(g.cellM(...p))) {
      invented++;
      h = extrapolate(p, h);
    }
    return { h, p };
  };
  const tiles = [], mountains = [];
  for (const key of far) {
    const [x, y] = key.split(',').map(Number), west = x * .75, south = y * .5, b = Buffer.alloc(126 * 126 * 2);
    let maxHeightM = 0;
    for (let i = 0; i < 126 ** 2; i++) {
      const z = clamp(Math.round(sample((x * 125 + i % 126) * .006, (y * 125 + Math.floor(i / 126)) * .004).h), -32768, 32767);
      b.writeInt16LE(z, i * 2);
      maxHeightM = Math.max(maxHeightM, z);
    }
    const sha256 = sha(b), url = '/art/far-terrain/map-' + sha256.slice(0, 16) + '.bin';
    emit('public' + url, b);
    tiles.push({ west, south, columns: 126, rows: 126, url, sha256, bytes: b.length, maxHeightM });
  }
  for (const key of near) {
    const [x, y] = key.split(',').map(Number), h = new Int32Array(257 ** 2), cover = new Uint8Array(h.length);
    let max = 0;
    for (let i = 0; i < h.length; i++) {
      const u = (x * 256 + i % 257 + .5) / 262144, v = (y * 256 + Math.floor(i / 257) + .5) / 262144;
      const t = sample(u * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / rad), c = g.cover(...t.p);
      h[i] = Math.round(Math.max(t.h, 0) / 2);
      max = Math.max(max, t.h);
      cover[i] = t.h <= 0 || ['lake', 'river', 'sea'].includes(c) ? 8 : c === 'snow' || t.h > snowLine ? 7 : c === 'rock' ? 5 : c.includes('forest') ? 3 : c === 'farmland' ? 2 : c === 'built-up' ? 1 : 4;
    }
    const b = pack(h, cover), digest = sha(b).slice(0, 12);
    emit('public/art/mountain-tiles/10-' + x + '-' + y + '-' + digest + '.bin', b);
    mountains.push([x, y, digest, b.length, Math.round(max)]);
  }
  return { invented, tiles, mountains };
}
export type TileGroup = ReturnType<typeof terrainTiles>;
export function assemble(m: Atlas, d: Design, plan: Plan, groups: TileGroup[], emit: Save) {
  const attribution = m.meta.licences ?? ['Map'];
  const invented = groups.reduce((n, g) => n + g.invented, 0), tiles = groups.flatMap(g => g.tiles), mountains = groups.flatMap(g => g.mountains);
  emit('src/render/generated/far-terrain.ts', Buffer.from('export const FAR_TERRAIN_TILES=' + JSON.stringify({
    id: 'map', dLon: .006, dLat: .004, tileLon: .75, tileLat: .5, encoding: 'Int16', source: 'Map', attribution: attribution.join(', '), tiles
  }) + ';\n'));
  emit('src/render/generated/mountain-tiles.ts', Buffer.from('export const MOUNTAIN_TILES:readonly [number,number,string,number,number][]=' + JSON.stringify(mountains) + ';\n'));
  if (invented && !d.notes.some(n => n.where === 'Horizon'))
    d.notes.push({ level: 'made', where: 'Horizon', what: invented + ' extrapolated samples', why: 'Map boundary' });
  const bbox = [180, 90, -180, -90], quantum = .00001;
  function encode(path: XY[]) {
    let a = 0, b = 0;
    return path.flatMap(p => {
      const { lon, lat } = plan.geo(p), x = Math.round(lon / quantum), y = Math.round(lat / quantum);
      bbox[0] = Math.min(bbox[0], lon);
      bbox[1] = Math.min(bbox[1], lat);
      bbox[2] = Math.max(bbox[2], lon);
      bbox[3] = Math.max(bbox[3], lat);
      const pair = [x - a, y - b];
      a = x;
      b = y;
      return pair;
    });
  }
  const roads = m.features.filter(f => ['roads', 'streets'].includes(f.layer)).map(f => [f.layer === 'roads' ? 4 : 0, ...encode(f.path)]);
  const places = m.features.filter(f => f.layer === 'places' && f.p.name).map(f => ({ name: f.p.name, at: encode([f.path[0]]) }));
  const areas = m.features.filter(f => ['coast', 'water', 'places'].includes(f.layer) && f.shape === 'Polygon').map(f => ({
    id: f.id, name: f.p.name ?? '', official: '', kind: f.layer, label: encode([f.path[0]]), rings: [encode(f.path), ...(f.holes ?? []).map(encode)]
  }));
  for (const f of m.features)
    if (f.layer === 'water' && f.shape === 'LineString')
      areas.push({
        id: f.id, name: f.p.name ?? '', official: '', kind: 'water', label: encode([f.path[0]]), rings: [encode(ribbon(f.path, Math.max(8, f.p.widthM ?? 12)))]
      });
  const raw = bytes({
    schemaVersion: 1, id: 'map', quantum, bbox, roadClasses: ['street', 'collector', 'arterial', 'ramp', 'highway', 'freeway'], attribution, roads, places, areas
  });
  const sha256 = sha(raw), url = '/map/map-' + sha256.slice(0, 16) + '.json';
  emit('public' + url, raw);
  emit('src/ui/generated/highway-1-map.ts', Buffer.from('export const HIGHWAY_1_MAP=' + JSON.stringify({
    url, sha256, bytes: raw.length, attribution, counts: {
      roads: roads.length, roadVertices: roads.reduce((s, v) => s + (v.length - 1) / 2, 0), areas: areas.length, places: places.length
    }
  }) + ';\n'));
}

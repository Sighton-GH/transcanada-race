#!/usr/bin/env node
/**
 * Lakes, rivers and the sea beside and under the road of the sections beyond Banff
 * (docs/SECTION-WATER.md): assets/geodata/hwy1-<id>/world/water-<sha16>.json, in the format of
 * SectionWaterFile in src/world/section-registry.ts. The game shapes the ground and draws the
 * surfaces from it (src/world/section-water.ts).
 *
 *   npm run water:build [-- <id>...]     every section whose map download is complete, or the ones named
 *   npm run water:check [-- <id>...]     recomputes and compares
 *
 * Where: the water areas of the section's OpenStreetMap download
 * (assets/geodata/osm-roadside/hwy1-<id>/raw), and the sea from the terrain itself.
 * How high: the terrain package. MRDEM's water surfaces are levelled, so the ground heights inside
 * a lake are its level; along a river they give a level that falls with it. Heights here are
 * CGVD2013 until the file is written; there they are WGS 84 ellipsoidal, as everything in the
 * package. No network.
 *
 * The map answer holds whole areas (a lake that touches the 450 m strip comes with its entire
 * shore), so inside and outside is counted along a scan line over the complete outline, however
 * far away it closes; only the cells within the ground's reach of the road are kept.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { LocalFrame } from './hwy1/geo.mjs';
import { RAW_SCHEMA, ROOT } from './osm/roadside-common.mjs';

export const WATER_SCHEMA = 'tcr-section-water/1';
/** A cell and its quarter, metres. */
export const CELL_M = 40, SUB_M = 10;
/** Scan lines through each quarter cell. */
const LINES = 4;
/** Share of a quarter cell that has to be water. */
const WET_SHARE = .45;
/** Cells are kept this far past the ground's reach, and never farther out than the second number. */
const REACH_PAD_M = 60, FARTHEST_M = 2500;
/** Ground this near the pavement was shaped for the road and says nothing about a water level. */
const ROAD_GROUND_M = 18;
/** Water stays this far below the road surface beside it, and this far below a bridge deck. */
const BELOW_ROAD_M = .45, BELOW_DECK_M = 1.6;
const RAW_CHUNK_M = 10_000;
/** Cells to look around for known ground: 480 m, as the game does. */
const FILL_CELLS = 12;

/** Sections with the sea beside the road, and a place on the road over it. The map has no outline of it there. */
export const SEA = { 'aulac-borden-carleton': { name: 'Northumberland Strait', atM: 57_000, highestM: .6 } };
/** Rivers that carry silt: those of the prairies and the tidal ones at the head of the Bay of Fundy. */
const SILTY_NAME = /Red River|Assiniboine|Saskatchewan|Souris|Qu'Appelle|Petitcodiac|Memramcook|Tantramar/i, PRAIRIE = [-113.6, -96.2];
export const LICENCES = [
  '© OpenStreetMap contributors, Open Database License (ODbL) 1.0. https://www.openstreetmap.org/copyright',
  'Natural Resources Canada, CanElevation MRDEM 30 m DTM, Open Government Licence - Canada, through the section\'s terrain package.',
];

const sha256 = data => createHash('sha256').update(data).digest('hex');
const cellKey = (i, k) => (i + 65536) * 131072 + k + 65536;
const cellOf = key => [Math.floor(key / 131072) - 65536, key % 131072 - 65536];

// ---- What counts as water --------------------------------------------------------------------
const FLOWING = new Set(['river', 'stream', 'canal', 'ditch', 'rapids', 'stream_pool', 'oxbow_channel']);
/** Kind of a mapped area: { flowing, lake, bay } or null where it is no open water. */
export function waterKind(tags) {
  if (!tags || tags.building) return null;
  if (!(['water', 'bay', 'strait'].includes(tags.natural) || ['riverbank', 'dock'].includes(tags.waterway) || tags.landuse === 'reservoir')) return null;
  if ([tags.intermittent, tags.seasonal, tags.covered, tags.tunnel].includes('yes') || tags.location === 'underground' || ['wastewater', 'sewage', 'basin'].includes(tags.water) && tags.intermittent !== 'no') return null;
  const lake = ['lake', 'pond', 'reservoir', 'lagoon', 'oxbow', 'harbour'].includes(tags.water) || /\b(lake|lac|pond|étang|reservoir|réservoir|lagoon|slough)\b/i.test(tags.name ?? '');
  return { flowing: tags.waterway === 'riverbank' || FLOWING.has(tags.water) || !lake && /\b(river|rivière|creek|canal|fleuve|ruisseau|brook|stream)\b/i.test(tags.name ?? ''), lake, bay: tags.natural === 'bay' || tags.natural === 'strait' };
}
const finite = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
/** Loose ends this near each other are a slip of the mapper's hand and are joined; farther apart, a part of the area is missing. */
const JOIN_ENDS_M = 250;
/**
 * Closed outlines of an area, or null where the answer does not hold all of it. Loose ends of an
 * outline that is open in the map itself are joined, nearest first; `joined` collects the joints in metres.
 */
export function outlinesOf(element, joined = []) {
  const lines = element.type === 'way' ? [element.geometry ?? []]
    : (element.members ?? []).filter(m => m.type === 'way' && ['outer', 'inner', ''].includes(m.role ?? '')).map(m => m.geometry ?? []);
  if (!lines.length || lines.some(line => line.length < 2 || !line.every(finite))) return null;
  // Every end has to be met by another one, or the count of crossings along a scan line means nothing.
  const ends = new Map();
  for (const line of lines) for (const p of [line[0], line.at(-1)]) { const k = `${p.lat},${p.lon}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
  const open = [...ends].filter(([, n]) => n % 2).map(([k]) => { const [lat, lon] = k.split(',').map(Number); return { lat, lon }; });
  while (open.length) {
    let best = [0, 1, Infinity];
    for (let a = 0; a < open.length; a++) for (let b = a + 1; b < open.length; b++) { const d = Math.hypot((open[a].lat - open[b].lat) * 111_200, (open[a].lon - open[b].lon) * 111_200 * Math.cos(open[a].lat * Math.PI / 180)); if (d < best[2]) best = [a, b, d]; }
    if (best[2] > JOIN_ENDS_M) return null;
    const [b] = open.splice(best[1], 1), [a] = open.splice(best[0], 1); lines.push([a, b]); joined.push(best[2]);
  }
  return lines;
}

// ---- Scan conversion ---------------------------------------------------------------------------
/** Columns of the cells to fill, by row: Map row -> sorted Int32Array. */
export function rowsOf(keys) {
  const rows = new Map();
  for (const key of keys) { const [i, k] = cellOf(key); const row = rows.get(k); if (row) row.push(i); else rows.set(k, [i]); }
  for (const [k, row] of rows) rows.set(k, Int32Array.from(row).sort());
  return rows;
}
/**
 * Share of each quarter cell inside closed outlines given as [x0, z0, x1, z1, ...] in metres, by
 * the even-odd rule: Map cellKey -> Float32Array(16). Only cells listed in `rows` are filled.
 */
export function coverage(segments, rows) {
  const out = new Map(); if (!rows.size) return out;
  let first = Infinity, last = -Infinity;
  for (const k of rows.keys()) { first = Math.min(first, k); last = Math.max(last, k); }
  const perCell = LINES * CELL_M / SUB_M, step = CELL_M / perCell, crossings = new Map(), from = first * perCell, to = (last + 1) * perCell - 1;
  for (let n = 0; n < segments.length; n += 4) {
    const x0 = segments[n], z0 = segments[n + 1], x1 = segments[n + 2], z1 = segments[n + 3];
    if (z0 === z1) continue;
    const low = Math.min(z0, z1), high = Math.max(z0, z1);
    // Lines at (line + 1/2) * step with low <= z < high.
    for (let line = Math.max(from, Math.ceil(low / step - .5)), end = Math.min(to, Math.ceil(high / step - .5) - 1); line <= end; line++) {
      if (!rows.has(Math.floor(line / perCell))) continue;
      const x = x0 + (x1 - x0) * ((line + .5) * step - z0) / (z1 - z0), list = crossings.get(line);
      if (list) list.push(x); else crossings.set(line, [x]);
    }
  }
  for (const [line, xs] of crossings) {
    if (xs.length % 2) throw new Error('An outline does not close');
    xs.sort((a, b) => a - b);
    const k = Math.floor(line / perCell), row = rows.get(k), sub = Math.floor((line - k * perCell) / LINES) * 4;
    for (let n = 0; n < xs.length; n += 2) {
      const a = xs[n], b = xs[n + 1];
      let lo = 0, hi = row.length; const i0 = Math.floor(a / CELL_M);
      while (lo < hi) { const mid = lo + hi >> 1; if (row[mid] < i0) lo = mid + 1; else hi = mid; }
      for (; lo < row.length && row[lo] * CELL_M < b; lo++) {
        const key = cellKey(row[lo], k); let cell = out.get(key); if (!cell) out.set(key, cell = new Float32Array(16));
        for (let c = 0; c < 4; c++) { const left = row[lo] * CELL_M + c * SUB_M, part = Math.min(b, left + SUB_M) - Math.max(a, left); if (part > 0) cell[sub + c] += part / SUB_M / LINES; }
      }
    }
  }
  return out;
}

// ---- The section -------------------------------------------------------------------------------
const readJson = path => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
export function sectionPaths(leg) { return { world: leg.world, raw: `assets/geodata/osm-roadside/hwy1-${leg.id}/raw` }; }
/** Saved map answers of a section and whether they cover its whole road. */
export function rawChunks(leg, lengthM) {
  const dir = resolve(ROOT, sectionPaths(leg).raw), names = existsSync(dir) ? readdirSync(dir).filter(n => /^chunk-\d{3}\.json\.gz$/.test(n)).sort() : [];
  return { names, complete: names.length === Math.ceil(lengthM / RAW_CHUNK_M),
    read: () => names.map(name => { const r = JSON.parse(gunzipSync(readFileSync(join(dir, name))).toString('utf8')); if (r.schema !== RAW_SCHEMA || r.routeId !== leg.routeId) throw new Error(`${name} is not a map answer for ${leg.routeId}`); return r; }) };
}

const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);
function ecefHeight([x, y, z]) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2)), h = 0;
  for (let i = 0; i < 6; i++) { const s = Math.sin(lat), n = A / Math.sqrt(1 - E2 * s * s); h = p / Math.cos(lat) - n; lat = Math.atan2(z, p * (1 - E2 * n / (n + h))); }
  return h;
}

/** Road stations every 10 m with the formation's extent, and the ground heights (CGVD2013) by quarter cell. */
export function readGround(leg) {
  const manifest = readJson(join(leg.world, 'route-manifest.json')), route = readJson(join(leg.world, manifest.route.url.replace(/^\/world\//, '')));
  const frame = new LocalFrame(route.origin), points = route.points, length = points.at(-1).chainage;
  const tiles = readJson(join(leg.world, 'stream-pilot/manifest.json')).tiles.map(t => JSON.parse(gunzipSync(readFileSync(resolve(ROOT, leg.world, t.path.replace(/^world\//, '')))).toString('utf8')));
  // Ellipsoidal minus CGVD2013 height along the road.
  const geoid = [];
  for (const tile of tiles) { const c = tile.sampleFields.indexOf('canonicalChainageMetres'), sea = tile.sampleFields.indexOf('groundCGVD2013Metres'), high = tile.sampleFields.indexOf('groundWGS84EllipsoidalMetres'); for (const s of tile.samples) geoid.push([s[c], s[high] - s[sea]]); }
  geoid.sort((a, b) => a[0] - b[0]);
  const at = (list, chainage) => { let lo = 0, hi = list.length - 1; while (hi - lo > 1) { const mid = lo + hi >> 1; if (list[mid][0] <= chainage) lo = mid; else hi = mid; } const [a, p] = list[lo], [b, q] = list[hi]; return p + (q - p) * Math.max(0, Math.min(1, b > a ? (chainage - a) / (b - a) : 0)); };
  const gaps = route.corridor?.medianGaps ?? [], divided = c => (route.dividedSpans ?? [[0, length]]).some(([a, b]) => c >= a && c <= b);
  const stations = []; let j = 1;
  for (let c = 0; ; c = Math.min(length, c + 10)) {
    while (j < points.length - 1 && points[j].chainage < c) j++;
    const a = points[j - 1], b = points[j], t = Math.max(0, Math.min(1, (c - a.chainage) / Math.max(1e-9, b.chainage - a.chainage))), height = a.height + (b.height - a.height) * t, width = a.width + (b.width - a.width) * t;
    const [x, , z] = frame.toLocal(a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t, height), n = at(geoid, c), two = !divided(c);
    stations.push({ c, x, z, y: height - n, n, lon: a.lon + (b.lon - a.lon) * t, lat: a.lat + (b.lat - a.lat) * t, right: width / 2 + 3, left: two || !gaps.length ? width / 2 + 3 : width / 2 + at(gaps, c) + width + 6, structure: a.structure === b.structure ? a.structure ?? 'road' : [a.structure, b.structure].includes('bridge') ? 'bridge' : 'road' });
    if (c >= length) break;
  }
  stations.forEach((s, n) => { const a = stations[Math.max(0, n - 1)], b = stations[Math.min(stations.length - 1, n + 1)], d = Math.hypot(b.x - a.x, b.z - a.z) || 1; s.tx = (b.x - a.x) / d; s.tz = (b.z - a.z) / d; });
  return { route, routeSha256: manifest.route.sha256, frame, coarse: coarseGround(readJson(join(leg.world, manifest.terrain.url.replace(/^\/world\//, ''))), frame), stations, tiles, length, reach: Math.min(FARTHEST_M, (route.corridor?.groundReachM ?? 820)) + REACH_PAD_M };
}
/** Ellipsoidal height of the section's 500 m elevation grid at a place, or undefined outside it. */
function coarseGround({ positions: p, rows, columns }, frame) {
  const last = (rows * columns - 1) * 3, turn = (columns - 1) * 3, ux = (p[turn] - p[0]) / (columns - 1), uz = (p[turn + 2] - p[2]) / (columns - 1), vx = (p[last] - p[turn]) / (rows - 1), vz = (p[last + 2] - p[turn + 2]) / (rows - 1), det = ux * vz - uz * vx;
  return (x, z) => {
    const u = ((x - p[0]) * vz - (z - p[2]) * vx) / det, v = (ux * (z - p[2]) - uz * (x - p[0])) / det, c = Math.floor(u), r = Math.floor(v); if (c < 0 || r < 0 || c > columns - 2 || r > rows - 2) return undefined;
    const at = (i, j) => p[(j * columns + i) * 3 + 1], y = (at(c, r) * (c + 1 - u) + at(c + 1, r) * (u - c)) * (r + 1 - v) + (at(c, r + 1) * (c + 1 - u) + at(c + 1, r + 1) * (u - c)) * (v - r);
    return ecefHeight(frame.toEcef([x, y, z]));
  };
}
/** Every cell within reach of the road, with the road station nearest its centre. */
export function cellsNear(stations, reach) {
  const near = new Map(), n = Math.ceil(reach / CELL_M);
  stations.forEach((s, index) => {
    // Every station near the road, every third one farther out.
    const m = index % 3 ? 3 : n, i0 = Math.floor(s.x / CELL_M), k0 = Math.floor(s.z / CELL_M);
    for (let i = i0 - m; i <= i0 + m; i++) for (let k = k0 - m; k <= k0 + m; k++) {
      const d = Math.hypot((i + .5) * CELL_M - s.x, (k + .5) * CELL_M - s.z); if (d > reach) continue;
      const key = cellKey(i, k), had = near.get(key);
      if (!had) near.set(key, { d, station: index }); else if (d < had.d) { had.d = d; had.station = index; }
    }
  });
  return near;
}
/**
 * Ground heights (CGVD2013) in cells the package's detailed terrain leaves out (the outside of bends, mostly), as the
 * game fills them (NaturalGround in src/world/natural-ground.ts): the nearest ground, easing onto the 500 m grid.
 */
function filledHeights(cells, heights, ground, near) {
  const out = [];
  for (const [key, share] of cells) {
    if (!share.some(v => v > WET_SHARE)) continue;
    const [i, k] = cellOf(key); let best = null, d = FILL_CELLS + .5;
    for (let a = -FILL_CELLS; a <= FILL_CELLS; a++) for (let b = -FILL_CELLS; b <= FILL_CELLS; b++) { const e = Math.hypot(a, b), h = e < d && heights.get(cellKey(i + a, k + b)); if (!h) continue; const known = [...h].filter(v => !Number.isNaN(v)); if (known.length) { d = e; best = known.reduce((m, v) => m + v, 0) / known.length; } }
    const far = ground.coarse((i + .5) * CELL_M, (k + .5) * CELL_M), grid = far === undefined ? undefined : far - ground.stations[near.get(key).station].n, t = Math.min(1, d * CELL_M / 260);
    if (best === null ? grid !== undefined : true) out.push(best === null ? grid : grid === undefined ? best : best + (grid - best) * t * t * (3 - 2 * t));
  }
  return out;
}
/** Ground height (CGVD2013) at the middle of every quarter cell the package's terrain covers. */
export function groundRaster(ground, near) {
  const heights = new Map(), { frame, stations, tiles } = ground;
  for (const tile of tiles) {
    const terrain = tile.pilotSurfaces.find(s => s.kind === 'terrain'), own = new LocalFrame(tile.pilotMeshOrigin), count = terrain.positions.length / 3, X = new Float64Array(count), Z = new Float64Array(count), H = new Float64Array(count);
    for (let v = 0; v < count; v++) { const ecef = own.toEcef([terrain.positions[v * 3], terrain.positions[v * 3 + 1], terrain.positions[v * 3 + 2]]), [x, , z] = frame.fromEcef(ecef); X[v] = x; Z[v] = z; H[v] = ecefHeight(ecef); }
    for (let t = 0; t < terrain.indices.length; t += 3) {
      const a = terrain.indices[t], b = terrain.indices[t + 1], c = terrain.indices[t + 2], den = (Z[b] - Z[c]) * (X[a] - X[c]) + (X[c] - X[b]) * (Z[a] - Z[c]); if (Math.abs(den) < 1e-6) continue;
      const i0 = Math.ceil(Math.min(X[a], X[b], X[c]) / SUB_M - .5), i1 = Math.floor(Math.max(X[a], X[b], X[c]) / SUB_M - .5), k0 = Math.ceil(Math.min(Z[a], Z[b], Z[c]) / SUB_M - .5), k1 = Math.floor(Math.max(Z[a], Z[b], Z[c]) / SUB_M - .5);
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        const x = (i + .5) * SUB_M, z = (k + .5) * SUB_M, u = ((Z[b] - Z[c]) * (x - X[c]) + (X[c] - X[b]) * (z - Z[c])) / den, v = ((Z[c] - Z[a]) * (x - X[c]) + (X[a] - X[c]) * (z - Z[c])) / den, w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const ci = Math.floor(i / 4), ck = Math.floor(k / 4), key = cellKey(ci, ck), cell = near.get(key); if (!cell) continue;
        let h = heights.get(key); if (!h) heights.set(key, h = new Float32Array(16).fill(NaN));
        h[(k - ck * 4) * 4 + i - ci * 4] = u * H[a] + v * H[b] + w * H[c] - stations[cell.station].n;
      }
    }
  }
  return heights;
}

/** Where a point lies beside the road at the station nearest it: metres outside the formation (0 on it), and that station. */
function beside(stations, start, x, z) {
  let best = start, d = Infinity;
  for (let n = Math.max(0, start - 9); n <= Math.min(stations.length - 1, start + 9); n++) { const e = Math.hypot(x - stations[n].x, z - stations[n].z); if (e < d) { d = e; best = n; } }
  const s = stations[best], lateral = (x - s.x) * s.tz - (z - s.z) * s.tx, along = Math.max(0, Math.abs((x - s.x) * s.tx + (z - s.z) * s.tz) - 6);
  return { station: s, outside: Math.hypot(along, Math.max(0, lateral - s.right, -lateral - s.left)) };
}

const quantile = (list, q) => { const s = Float64Array.from(list).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
/** Level (CGVD2013) of one body in each of its cells: one for standing water, falling along a river. */
export function bodyLevels(cells, heights, near, stations, kind) {
  const samples = new Map(), all = [];
  for (const [key, share] of cells) {
    const h = heights.get(key); if (!h) continue;
    const [i, k] = cellOf(key), own = [];
    for (let b = 0; b < 16; b++) if (share[b] > .95 && !Number.isNaN(h[b])) {
      if (near.get(key).d < 130 && beside(stations, near.get(key).station, i * CELL_M + (b % 4 + .5) * SUB_M, k * CELL_M + (Math.floor(b / 4) + .5) * SUB_M).outside < ROAD_GROUND_M) continue;
      own.push(h[b]);
    }
    if (own.length) { samples.set(key, own); all.push(...own); }
  }
  if (all.length < 3) for (const [key, share] of cells) { const h = heights.get(key); if (h) for (let b = 0; b < 16; b++) if (share[b] > WET_SHARE && !Number.isNaN(h[b])) all.push(h[b]); }
  if (!all.length) return null;
  const count = [...samples.values()].reduce((n, own) => n + own.length, 0);
  const spread = quantile(all, .85) - quantile(all, .15), levels = new Map();
  if (!kind.flowing && (kind.lake || kind.bay || !fallsAlong(samples)) || samples.size < 4) { const level = quantile(all, .25); for (const key of cells.keys()) levels.set(key, level); return { levels, standing: true, spread, count }; }
  // A river: the lower ground of its bed around each cell, carried on into cells without any.
  const window = (key, r) => { const [i, k] = cellOf(key), list = []; for (let a = i - r; a <= i + r; a++) for (let b = k - r; b <= k + r; b++) { const s = samples.get(cellKey(a, b)); if (s) list.push(...s); } return list; };
  const open = [];
  for (const key of cells.keys()) { const list = window(key, 2); if (list.length >= 4) levels.set(key, quantile(list, .25)); else open.push(key); }
  const beside4 = key => { const [i, k] = cellOf(key); return [cellKey(i + 1, k), cellKey(i - 1, k), cellKey(i, k + 1), cellKey(i, k - 1), cellKey(i + 1, k + 1), cellKey(i - 1, k - 1), cellKey(i + 1, k - 1), cellKey(i - 1, k + 1)]; };
  for (let left = open, pass = 0; left.length && pass < 400; pass++) {
    const found = [], rest = [];
    for (const key of left) { const have = beside4(key).map(n => levels.get(n)).filter(v => v !== undefined); if (have.length) found.push([key, have.reduce((a, b) => a + b, 0) / have.length]); else rest.push(key); }
    if (!found.length) { const level = quantile(all, .25); for (const key of rest) levels.set(key, level); break; }
    for (const [key, v] of found) levels.set(key, v);
    left = rest;
  }
  for (let pass = 0; pass < 12; pass++) smoothLevels(levels, beside4);
  return { levels, standing: false, spread, count };
}
/** Whether the ground in an area without a name or kind falls steadily from one end to the other: a river, not a lake with banks. */
function fallsAlong(samples) {
  const spots = [...samples].filter(([, own]) => own.length >= 6).map(([key, own]) => [...cellOf(key), quantile(own, .25)]); if (spots.length < 12) return false;
  const mean = n => spots.reduce((a, s) => a + s[n], 0) / spots.length, mi = mean(0), mk = mean(1), mh = mean(2); let ii = 0, kk = 0, ik = 0;
  for (const [i, k] of spots) { ii += (i - mi) ** 2; kk += (k - mk) ** 2; ik += (i - mi) * (k - mk); }
  const turn = Math.atan2(2 * ik, ii - kk) / 2, along = spots.map(([i, k, h]) => [(i - mi) * Math.cos(turn) + (k - mk) * Math.sin(turn), h - mh]);
  let uu = 0, uh = 0, hh = 0, low = Infinity, high = -Infinity; for (const [u, h] of along) { uu += u * u; uh += u * h; hh += h * h; low = Math.min(low, u); high = Math.max(high, u); }
  return Math.abs(uh / uu) * (high - low) > 1.5 && uh * uh / (uu * hh || 1) > .5;
}
function smoothLevels(levels, neighbours) {
  const next = [];
  for (const [key, v] of levels) { let sum = v * 2, n = 2; for (const o of neighbours(key)) { const w = levels.get(o); if (w !== undefined) { sum += w; n++; } } next.push([key, sum / n]); }
  for (const [key, v] of next) levels.set(key, v);
}

/** The sea: ground at or below `highestM` joined to the place on the road that crosses it. */
export function seaCells(heights, near, stations, sea) {
  const wet = new Map(), isWet = (i, k) => {
    const h = heights.get(cellKey(Math.floor(i / 4), Math.floor(k / 4))); if (!h) return undefined;
    const v = h[(k - Math.floor(k / 4) * 4) * 4 + i - Math.floor(i / 4) * 4]; return Number.isNaN(v) ? undefined : v <= sea.highestM;
  };
  const stack = stations.filter(s => Math.abs(s.c - sea.atM) < 500).flatMap(s => [-90, 90].map(d => [Math.floor((s.x + s.tz * d) / SUB_M), Math.floor((s.z - s.tx * d) / SUB_M)])), seen = new Set(), low = [];
  while (stack.length) {
    const [i, k] = stack.pop(), id = cellKey(i, k); if (seen.has(id)) continue; seen.add(id);
    const at = cellKey(Math.floor(i / 4), Math.floor(k / 4)), cell = near.get(at), state = isWet(i, k);
    // The package's terrain leaves out the strip under the road, and ends a little before the cells do: under a bridge
    // and past its edge the sea goes on.
    if (!cell || state === false || state === undefined && cell.d < 600 && !(cell.d < 60 && stations[cell.station].structure === 'bridge')) continue;
    let share = wet.get(at); if (!share) wet.set(at, share = new Float32Array(16));
    const bit = (k - Math.floor(k / 4) * 4) * 4 + i - Math.floor(i / 4) * 4; share[bit] = 1; if (state) low.push(heights.get(at)[bit]);
    stack.push([i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]);
  }
  return { cells: wet, level: low.length ? quantile(low, .5) : 0 };
}

/** Cells and levels of every mapped water area of a section (heights CGVD2013). */
export function surveyWater(elements, ground) {
  const { stations, frame, reach } = ground, near = cellsNear(stations, reach), rows = rowsOf(near.keys()), heights = groundRaster(ground, near);
  const stats = { areas: 0, incomplete: [], closed: [], offGround: [], tiny: 0, filled: 0, shared: 0, dropped: 0, lowered: 0, highestLoweringM: 0 }, bodies = [];
  // The section's box, to leave out areas nowhere near a cell.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const s of stations) { x0 = Math.min(x0, s.x - reach); x1 = Math.max(x1, s.x + reach); z0 = Math.min(z0, s.z - reach); z1 = Math.max(z1, s.z + reach); }
  // The height a map point is projected with depends on the point alone: lines that meet there must
  // meet in metres as well, or a scan line can slip through between them.
  const coarse = stations.filter((_, n) => n % 100 === 0), heightNear = (lon, lat) => { let best = coarse[0], d = Infinity; const c = Math.cos(best.lat * Math.PI / 180); for (const s of coarse) { const e = ((s.lon - lon) * c) ** 2 + (s.lat - lat) ** 2; if (e < d) { d = e; best = s; } } return best.y + best.n; };
  for (const element of elements) {
    const kind = waterKind(element.tags); if (!kind) continue;
    const joints = [], lines = outlinesOf(element, joints); if (!lines) { stats.incomplete.push(`${element.type}/${element.id}`); continue; }

    const segments = []; let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (const line of lines) { let px = 0, pz = 0; line.forEach((p, n) => { const [x, , z] = frame.toLocal(p.lon, p.lat, heightNear(p.lon, p.lat)); if (n) segments.push(px, pz, x, z); px = x; pz = z; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }); }
    if (bx1 < x0 || bx0 > x1 || bz1 < z0 || bz0 > z1) continue;
    const cells = coverage(segments, rows); if (!cells.size) continue;
    // Pools too small to fill half a quarter cell anywhere.
    if (![...cells.values()].some(share => share.some(v => v >= WET_SHARE))) { stats.tiny++; continue; }
    if (joints.length) stats.closed.push(`${element.type}/${element.id} (${joints.map(d => `${d.toFixed(0)} m`).join(', ')})`);
    let level = bodyLevels(cells, heights, near, stations, kind);
    // Between the pieces of detailed terrain; past the ends of the section, where it stops, there is nothing to stand in.
    const reached = level ? [] : filledHeights(cells, heights, ground, near).sort((a, b) => a - b), end = level ? 0 : [...cells.keys()].map(key => near.get(key)).reduce((a, b) => b.d < a.d ? b : a).station;
    if (reached.length && end > 0 && end < stations.length - 1) { const at = quantile(reached, .25); level = { levels: new Map([...cells.keys()].map(key => [key, at])), standing: true, spread: reached.at(-1) - reached[0], count: 0 }; stats.filled++; }
    if (!level) { stats.offGround.push({ id: `${element.type}/${element.id}`, ...[...cells.keys()].map(key => near.get(key)).reduce((a, b) => b.d < a.d ? b : a) }); continue; }
    stats.areas++;
    const lon = lines[0][0].lon, name = element.tags.name;
    bodies.push({ id: `${element.type}/${element.id}`, name, cells, ...level, tone: kind.bay && level.levels.values().next().value < 1.5 ? 'sea' : SILTY_NAME.test(name ?? '') || kind.flowing && lon > PRAIRIE[0] && lon < PRAIRIE[1] ? 'silty' : 'clear' });
  }
  return { near, heights, bodies, stats };
}
/**
 * A lake that two sections touch stands at one level: the one from the section that sees more of it.
 * `others` are the areas of the neighbouring sections.
 */
export function shareLevels(bodies, others) {
  const best = new Map(); let changed = 0;
  for (const body of others) if (body.standing && (best.get(body.id)?.count ?? -1) < body.count) best.set(body.id, body);
  for (const body of bodies) {
    const other = best.get(body.id); if (!other || !body.standing || other.count < body.count || other.count === body.count && other.levels.values().next().value >= body.levels.values().next().value) continue;
    const level = other.levels.values().next().value; for (const key of body.levels.keys()) body.levels.set(key, level); changed++;
  }
  return changed;
}

/** A river goes on at the height it has in the next section: within the first distance (metres) of the join both take the middle, and ease back to their own by the second. */
const JOIN_LEVEL_M = [300, 700];
export function blendRivers(bodies, ground, other) {
  const { frame, stations } = ground, joints = [stations[0], stations.at(-1)], ends = [other.ground.stations.at(-1), other.ground.stations[0]].map(s => other.ground.frame.toEcef(other.ground.frame.toLocal(s.lon, s.lat, s.y + s.n))).map(p => frame.fromEcef(p));
  const n = [0, 1].sort((a, b) => Math.hypot(ends[a][0] - joints[a].x, ends[a][2] - joints[a].z) - Math.hypot(ends[b][0] - joints[b].x, ends[b][2] - joints[b].z))[0], [jx, jy, jz] = ends[n];
  let most = 0;
  for (const body of bodies) {
    const twin = body.standing ? undefined : other.survey.bodies.find(b => b.id === body.id && !b.standing); if (!twin) continue;
    for (const [key, level] of body.levels) {
      const [i, k] = cellOf(key), x = (i + .5) * CELL_M, z = (k + .5) * CELL_M, d = Math.hypot(x - jx, z - jz); if (d >= JOIN_LEVEL_M[1]) continue;
      const [ox, , oz] = other.ground.frame.fromEcef(frame.toEcef([x, jy, z])), theirs = twin.levels.get(cellKey(Math.floor(ox / CELL_M), Math.floor(oz / CELL_M))); if (theirs === undefined) continue;
      const t = 1 - Math.max(0, Math.min(1, (d - JOIN_LEVEL_M[0]) / (JOIN_LEVEL_M[1] - JOIN_LEVEL_M[0]))), step = (theirs - level) / 2 * t * t * (3 - 2 * t);
      body.levels.set(key, level + step); most = Math.max(most, Math.abs(step));
    }
  }
  return most;
}

/** Everything `build` writes for a section, from its package and the map elements beside it; `others` are the sections beside it, as { ground, survey }. */
export function compileWater(leg, elements, ground = readGround(leg), others = [], survey = surveyWater(elements, ground)) {
  const { stations } = ground, { near, heights, stats } = survey, sea = SEA[leg.id];
  const bodies = survey.bodies.map(body => ({ ...body, levels: new Map(body.levels) }));
  stats.shared = shareLevels(bodies, others.flatMap(o => o.survey.bodies)); stats.blendedM = Math.max(0, ...others.map(o => blendRivers(bodies, ground, o)));
  if (sea) {
    const s = seaCells(heights, near, stations, sea);
    // Bays and pools the tide fills stand as high as the sea.
    for (const body of bodies) if (body.standing && body.levels.values().next().value < s.level + .4) { body.tone = 'sea'; for (const key of body.levels.keys()) body.levels.set(key, s.level); }
    bodies.push({ id: 'sea', name: sea.name, cells: s.cells, levels: new Map([...s.cells.keys()].map(key => [key, s.level])), tone: 'sea', standing: true, spread: 0, count: 0 });
  }

  // One body to a cell: the one with the most water in it. Its share is that of all of them.
  const merged = new Map();
  bodies.sort((a, b) => a.id < b.id ? -1 : 1).forEach((body, n) => { for (const [key, share] of body.cells) {
    const sum = share.reduce((a, b) => a + b, 0); if (sum < .2) continue;
    const had = merged.get(key);
    if (!had) merged.set(key, { body: n, sum, share: Float32Array.from(share), level: body.levels.get(key) });
    else { for (let b = 0; b < 16; b++) had.share[b] = Math.max(had.share[b], share[b]); if (sum > had.sum) Object.assign(had, { body: n, sum, level: body.levels.get(key) }); }
  } });
  // The road: water stays under a deck and off a road that lies lower than it.
  const out = bodies.map(() => []);
  for (const [key, cell] of [...merged].sort((a, b) => { const [i, k] = cellOf(a[0]), [m, n] = cellOf(b[0]); return k - n || i - m; })) {
    const [i, k] = cellOf(key), at = near.get(key); let mask = 0, level = cell.level; const spots = [];
    for (let b = 0; b < 16; b++) { if (cell.share[b] < WET_SHARE) continue; mask |= 1 << b; if (at.d < 330) spots.push([b, beside(stations, at.station, i * CELL_M + (b % 4 + .5) * SUB_M, k * CELL_M + (Math.floor(b / 4) + .5) * SUB_M)]); }
    for (const [, spot] of spots) if (spot.station.structure === 'bridge' && spot.outside < 40 && level > spot.station.y - BELOW_DECK_M) { stats.lowered++; stats.highestLoweringM = Math.max(stats.highestLoweringM, level - spot.station.y + BELOW_DECK_M); level = spot.station.y - BELOW_DECK_M; }
    for (const [b, spot] of spots) { const over = level - (spot.station.y - BELOW_ROAD_M); if (spot.station.structure === 'road' && over > 0 && spot.outside < 14 + 3 * over) { mask &= ~(1 << b); stats.dropped++; } }
    if (mask) out[cell.body].push(i, k, mask, Math.round((level + stations[at.station].n) * 100));
  }
  const groups = new Map();
  bodies.forEach((body, n) => {
    if (!out[n].length) return;
    const id = `${body.tone}|${body.name ?? ''}`; let g = groups.get(id); if (!g) groups.set(id, g = { tone: body.tone, ...(body.name ? { name: body.name } : {}), cells: [], runs: [] });
    // Open water comes as rows of whole cells at one level; the list is in that order.
    const list = out[n];
    for (let at = 0, end = 0; at < list.length; at = end) {
      end = at + 4;
      if (list[at + 2] === 65535) while (end < list.length && list[end] === list[end - 4] + 1 && list[end + 1] === list[at + 1] && list[end + 2] === 65535 && list[end + 3] === list[at + 3]) end += 4;
      if (end - at > 4) g.runs.push(list[at], list[at + 1], (end - at) / 4, list[at + 3]); else for (let m = at; m < end; m++) g.cells.push(list[m]);
    }
  });
  for (const g of groups.values()) if (!g.runs.length) delete g.runs;
  const file = { schema: WATER_SCHEMA, routeId: leg.routeId, routeSha256: ground.routeSha256, cellM: CELL_M, licences: sea && !bodies.some(b => b.id !== 'sea') ? LICENCES.slice(1) : LICENCES, bodies: [...groups.values()] };
  // How the levels sit in the surveyed ground: shares of each body well above and well below it.
  const fit = body => { let n = 0, over = 0, under = 0; for (const [key, share] of body.cells) { const h = heights.get(key), level = body.levels.get(key); if (h) for (let b = 0; b < 16; b++) if (share[b] > .95 && !Number.isNaN(h[b])) { n++; if (level > h[b] + 1.5) over++; if (level < h[b] - 4) under++; } } return { over: over / Math.max(1, n), under: under / Math.max(1, n) }; };
  return { file, stats, bodies: bodies.map(b => ({ id: b.id, name: b.name, tone: b.tone, standing: b.standing, spread: b.spread, cells: b.cells.size, level: b.levels.values().next().value ?? NaN, ...fit(b) })) };
}

export function uniqueElements(chunks) {
  const seen = new Map();
  for (const chunk of chunks) for (const e of chunk.elements) if (waterKind(e.tags)) seen.set(`${e.type}/${e.id}`, e);
  return [...seen.values()].sort((a, b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);
}
export const waterText = file => `${JSON.stringify(file)}\n`;
export const waterFile = world => { const names = readdirSync(resolve(ROOT, world)).filter(n => /^water-[0-9a-f]{16}\.json$/.test(n)); return names.length === 1 ? names[0] : null; };

/** Remembers the last few results of `make` by section. */
function lately(make, most) {
  const made = new Map();
  return (leg, ...rest) => { if (!made.has(leg.id)) { const result = make(leg, ...rest); made.set(leg.id, result); if (made.size > most) made.delete(made.keys().next().value); } return made.get(leg.id); };
}
const waterAreas = lately(leg => { const raw = rawChunks(leg, Infinity); return uniqueElements(raw.read()); }, 5);
/** A section with the areas of the sections beside it as well: a lake at the join may touch the strip of one of them only. */
const surveyed = lately((leg, east) => {
  const ground = readGround(leg), raw = rawChunks(leg, ground.length), at = east.indexOf(leg);
  if (!raw.complete) return { missing: `${raw.names.length} of ${Math.ceil(ground.length / RAW_CHUNK_M)} map answers` };
  const elements = uniqueElements([at - 1, at + 1, at].filter(n => east[n]).map(n => ({ elements: waterAreas(east[n]) })));
  return { elements, ground, survey: surveyWater(elements, ground) };
}, 3);
export function section(leg, east) {
  const at = east.indexOf(leg), neighbours = [east[at - 1], east[at + 1]].filter(Boolean).map(n => surveyed(n, east)), own = surveyed(leg, east);
  if (own.missing) return own;
  const short = neighbours.filter(n => n.missing).length;
  return { ...compileWater(leg, own.elements, own.ground, neighbours.filter(n => n.survey), own.survey), short, stations: own.ground.stations.length };
}
/** Cells of a water file. */
export const cellCount = file => file.bodies.reduce((n, b) => n + b.cells.length / 4 + (b.runs ?? []).reduce((m, v, at) => at % 4 === 2 ? m + v : m, 0), 0);

function main([command, ...args]) {
  const legs = readJson('tools/legs/highway-1-legs.json').legs, east = legs.slice(legs.findIndex(l => l.id === 'golden-banff') + 1), names = args.filter(a => !a.startsWith('--'));
  const unknown = names.filter(n => !east.some(l => l.id === n));
  if (!['build', 'check'].includes(command) || unknown.length) { console.error(unknown.length ? `no such section beyond Banff: ${unknown.join(', ')}` : 'usage: section-water.mjs build|check [section id...] [--verbose]'); process.exitCode = 2; return; }
  let waiting = 0;
  for (const leg of east.filter(l => !names.length || names.includes(l.id))) {
    const t0 = performance.now(), had = waterFile(leg.world), made = section(leg, east);
    if (made.missing) {
      waiting++; console.log(`${leg.id}: map download incomplete (${made.missing}), ${had ? 'its water file stands' : 'no water yet'}`);
      if (names.length && command === 'build') process.exitCode = 1;
      continue;
    }
    const text = waterText(made.file), name = `water-${sha256(text).slice(0, 16)}.json`, world = resolve(ROOT, leg.world), cells = cellCount(made.file);
    if (command === 'check') {
      if (had === name && readFileSync(join(world, name), 'utf8') === text) console.log(`${leg.id}: ${name} is up to date`);
      else { console.error(`${leg.id}: ${had ?? 'the water file'} is out of date or missing: npm run water:build -- ${leg.id}`); process.exitCode = 1; }
      continue;
    }
    if (had !== name) writeFileSync(join(world, name), text);
    for (const n of readdirSync(world)) if (/^water-[0-9a-f]{16}\.json$/.test(n) && n !== name) unlinkSync(join(world, n));
    const s = made.stats, past = s.offGround.filter(o => o.station === 0 || o.station === made.stations - 1), lost = s.offGround.filter(o => !past.includes(o));
    console.log(`${leg.id}: ${had === name ? 'unchanged' : 'wrote'} ${name} (${Math.round(text.length / 1024)} KB), ${s.areas} areas, ${cells} cells, ${s.dropped} quarter cells left out beside a lower road, ${s.lowered ? `${s.lowered} lowered under decks by up to ${s.highestLoweringM.toFixed(1)} m` : 'none lowered under decks'}${s.shared ? `, ${s.shared} levels from the section beside it` : ''}${s.blendedM > .005 ? `, rivers moved by up to ${s.blendedM.toFixed(2)} m at a join` : ''}${s.filled ? `, ${s.filled} between the detailed terrain` : ''}${s.tiny ? `, ${s.tiny} pools too small to show` : ''}${past.length ? `, ${past.length} areas past its ends` : ''}${lost.length ? `, LEFT OUT, no ground known there: ${lost.map(o => `${o.id} (${o.d.toFixed(0)} m from the road at km ${(o.station / 100).toFixed(1)})`).join(' ')}` : ''}${made.short ? ', A NEIGHBOUR WITHOUT ITS MAP DOWNLOAD' : ''}${s.closed.length ? `, open outlines closed: ${s.closed.join(' ')}` : ''}${s.incomplete.length ? `, LEFT OUT, outlines with parts missing: ${s.incomplete.join(' ')}` : ''} [${((performance.now() - t0) / 1000).toFixed(0)} s]`);
    if (args.includes('--verbose')) for (const b of made.bodies.sort((a, b) => b.cells - a.cells).slice(0, 40)) console.log(`    ${b.id} ${b.name ?? '-'} ${b.tone} ${b.standing ? 'standing' : 'flowing'} spread ${b.spread.toFixed(2)} cells ${b.cells} level ${b.level.toFixed(2)} above ground ${Math.round(b.over * 100)} % cut in ${Math.round(b.under * 100)} %`);
  }
  if (waiting) console.log(`${waiting} sections are waiting for their map download`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

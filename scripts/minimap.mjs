#!/usr/bin/env node
/**
 * Corner map generator.
 *
 *   node scripts/minimap.mjs build [tools/minimap/highway-1-map.json]
 *   node scripts/minimap.mjs check [tools/minimap/highway-1-map.json]
 *
 * Builds the data behind the HUD's corner map (src/ui/minimap.ts) from geography that is
 * already in the repository: the Trans-Canada Highway network and its ramps (National Road
 * Network), the main streets of the BC towns on the route plus every street within
 * `streetBufferM` of a race stage (the town extractions of the National Road Network),
 * official municipal boundaries (BC, and the City of Calgary) and community names (National
 * Road Network place names, BC Geographical Names for stage checkpoints). Lines and rings are
 * simplified in metres, stored as delta-coded 1e-5 degree integers, and written to a
 * content-addressed JSON file under `assetDir`, served at `assetUrlPrefix`. The generated
 * module names that file with its SHA-256 so the game can verify it.
 *
 * `build` writes the asset and the module; `check` fails when either is missing or stale
 * (tests/minimap-data.test.ts runs it). See docs/MINIMAP.md.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CONFIG = 'tools/minimap/highway-1-map.json';
export const MAP_SCHEMA = 'tcr-minimap/1';
export const QUANTUM = 1e-5;
/** Road classes in drawing order (index = class code in the asset). */
export const ROAD_CLASSES = ['street', 'collector', 'arterial', 'ramp', 'highway', 'freeway'];
const NRN_CLASS = {
  'Local / Street': 'street', 'Local / Strata': 'street', 'Local / Unknown': 'street',
  Collector: 'collector', Arterial: 'arterial', Ramp: 'ramp', 'Expressway / Highway': 'highway', Freeway: 'freeway',
};
const M_PER_DEG_LAT = 111_132;
const M_PER_DEG_LON_EQ = 111_320;

const read = path => readFileSync(resolve(ROOT, path));
const readJson = path => JSON.parse(path.endsWith('.gz') ? gunzipSync(read(path)).toString('utf8') : read(path).toString('utf8'));

/** Local metres around a latitude, for simplification and distances. */
function projector(lat0) {
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * Math.PI / 180);
  return { x: lon => lon * kx, y: lat => lat * M_PER_DEG_LAT };
}

/** Douglas-Peucker on [lon, lat] pairs with a tolerance in metres. Keeps both ends. */
export function simplify(points, toleranceM) {
  if (points.length <= 2) return points.slice();
  const p = projector(points[0][1]), xs = points.map(q => p.x(q[0])), ys = points.map(q => p.y(q[1]));
  const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]], t2 = toleranceM * toleranceM;
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = -1, index = -1;
    const dx = xs[b] - xs[a], dy = ys[b] - ys[a], len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      let ex = xs[i] - xs[a], ey = ys[i] - ys[a];
      if (len2 > 0) { const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / len2)); ex -= t * dx; ey -= t * dy; }
      const d2 = ex * ex + ey * ey; if (d2 > worst) { worst = d2; index = i; }
    }
    if (worst > t2) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** [lon, lat] pairs to delta-coded quantised integers: x0, y0, dx1, dy1, ... */
export function encode(points) {
  const out = []; let px = 0, py = 0;
  for (const [lon, lat] of points) {
    const x = Math.round(lon / QUANTUM), y = Math.round(lat / QUANTUM);
    if (out.length && x === px && y === py) continue;
    out.push(x - px, y - py); px = x; py = y;
  }
  return out;
}

const bboxOf = points => points.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const lines = geometry => geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
const polygons = geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
const ring2d = ring => ring.map(([lon, lat]) => [lon, lat]);

/** Every race stage's road as [lon, lat] points, from each leg's packaged world. */
function legRoutes(config) {
  const legs = readJson(config.legs).legs;
  return legs.map(leg => {
    const manifest = readJson(join(leg.world, 'route-manifest.json'));
    const route = readJson(join(leg.world, manifest.route.url.slice('/world/'.length)));
    return { leg, points: route.points.map(p => [p.lon, p.lat]) };
  });
}

/** Grid of route points (every ~100 m) for "is this within N metres of a race road". */
function routeNearness(routes, bufferM) {
  const lat0 = 50.5, p = projector(lat0), cell = bufferM, grid = new Map();
  for (const { points } of routes) {
    let last = null;
    for (const [lon, lat] of points) {
      const x = p.x(lon), y = p.y(lat);
      if (last && Math.hypot(x - last[0], y - last[1]) < 100) continue; last = [x, y];
      const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      (grid.get(key) ?? grid.set(key, []).get(key)).push(x, y);
    }
  }
  // Local scale changes with latitude; measure with each point's own latitude scale.
  return (lon, lat) => {
    const k = Math.cos(lat * Math.PI / 180) / Math.cos(lat0 * Math.PI / 180);
    const x = p.x(lon), y = p.y(lat), cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(`${cx + i},${cy + j}`); if (!list) continue;
      for (let n = 0; n < list.length; n += 2) if (Math.hypot((x - list[n]) * k, y - list[n + 1]) <= bufferM) return true;
    }
    return false;
  };
}

/** Joins road pieces of one class end to end where exactly two pieces meet. */
export function chain(pieces) {
  const key = ([lon, lat]) => `${Math.round(lon / QUANTUM)},${Math.round(lat / QUANTUM)}`;
  const ends = new Map(), used = new Uint8Array(pieces.length);
  pieces.forEach((piece, i) => { for (const end of [key(piece[0]), key(piece.at(-1))]) (ends.get(end) ?? ends.set(end, []).get(end)).push(i); });
  // Only a node where exactly two pieces meet continues a line; junctions end it.
  const next = end => { const list = ends.get(end); return list.length === 2 ? list.find(j => !used[j]) : undefined; };
  const out = [];
  for (let i = 0; i < pieces.length; i++) {
    if (used[i]) continue; used[i] = 1; let line = pieces[i].slice();
    for (let pass = 0; pass < 2; pass++) {
      for (;;) {
        const end = key(line.at(-1)), j = next(end);
        if (j === undefined) break;
        used[j] = 1; const piece = pieces[j];
        line = key(piece[0]) === end ? line.concat(piece.slice(1)) : line.concat(piece.slice(0, -1).reverse());
      }
      line.reverse();
    }
    out.push(line);
  }
  return out;
}

/** Display name and kind of a municipality from its official name. */
export function municipalityName(official) {
  const name = official.replace(/^The Corporation of (the )?/i, '').trim();
  let match = /^(City|Town|Village|District Municipality|District|Township|Resort Municipality|Island Municipality|Municipality) of (.+)$/.exec(name);
  if (match) return { name: match[2], kind: match[1] };
  match = /^(.+?) (Regional Municipality|Mountain Resort Municipality|Municipality)$/.exec(name);
  if (match) return { name: match[1], kind: match[2] };
  return { name, kind: 'Municipality' };
}

/** Signed area (deg^2, scaled) and a label point inside a ring set (widest scanline span). */
function ringArea(ring) { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]); return a / 2; }
export function labelPoint(rings) {
  const outer = rings.reduce((best, r) => Math.abs(ringArea(r)) > Math.abs(ringArea(best)) ? r : best, rings[0]);
  const b = bboxOf(outer); let best = null;
  for (let step = 1; step < 16; step++) {
    const lat = b[1] + (b[3] - b[1]) * step / 16, xs = [];
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[j], [x2, y2] = ring[i];
      if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + (lat - y1) / (y2 - y1) * (x2 - x1));
    }
    xs.sort((m, n) => m - n);
    // Prefer wide spans near the middle latitude.
    const weight = 1 - Math.abs(step - 8) / 16;
    for (let i = 0; i + 1 < xs.length; i += 2) { const w = (xs[i + 1] - xs[i]) * weight; if (!best || w > best.w) best = { w, at: [(xs[i] + xs[i + 1]) / 2, lat] }; }
  }
  return best?.at ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

const samePoint = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
/** Joins a multipolygon's outer member ways end to end into rings (an unclosed run is dropped). */
function stitchRings(members) {
  const pieces = members.filter(m => m.type === 'way' && m.role !== 'inner' && (m.geometry?.length ?? 0) >= 2).map(m => m.geometry.map(p => [p.lon, p.lat]));
  const rings = [], used = new Set();
  for (let i = 0; i < pieces.length; i++) {
    if (used.has(i)) continue;
    let ring = pieces[i].slice(); used.add(i);
    for (let grew = true; grew && !samePoint(ring[0], ring.at(-1));) {
      grew = false;
      for (let j = 0; j < pieces.length; j++) {
        if (used.has(j)) continue;
        const piece = pieces[j];
        if (samePoint(ring.at(-1), piece[0])) { ring = ring.concat(piece.slice(1)); used.add(j); grew = true; break; }
        if (samePoint(ring.at(-1), piece.at(-1))) { ring = ring.concat(piece.slice(0, -1).reverse()); used.add(j); grew = true; break; }
      }
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
/** Water rings of an Overpass response: closed water ways, and the outer rings of water multipolygons. */
export function waterRings(elements) {
  const wet = tags => !!tags && (tags.natural === 'water' || tags.landuse === 'reservoir' || tags.waterway === 'riverbank' || tags.waterway === 'dock');
  const rings = [];
  for (const element of elements) {
    if (!wet(element.tags)) continue;
    if (element.type === 'way' && (element.geometry?.length ?? 0) >= 4) {
      const ring = element.geometry.map(p => [p.lon, p.lat]);
      if (samePoint(ring[0], ring.at(-1))) rings.push(ring);
    } else if (element.type === 'relation') for (const ring of stitchRings(element.members ?? [])) {
      if (samePoint(ring[0], ring.at(-1))) rings.push(ring);
    }
  }
  return rings;
}

/**
 * Every coordinate list the game decodes is delta-coded pairs: an odd list would leave the decoder reading half a
 * point, and it drops the remainder silently (src/ui/minimap-data.ts), so the build refuses one instead of writing an
 * asset the game would quietly shorten. `skip` is the leading field a road carries (its class code).
 */
export function assertCodedPairs(label, coded, skip = 0, minimumPoints = 0) {
  if (!Array.isArray(coded) || !coded.every(Number.isInteger)) throw new Error(`${label} must be a list of integers`);
  const values = coded.length - skip;
  if (values < 0 || values % 2 !== 0) throw new Error(`${label} has ${values} coordinates after ${skip} leading value(s), which is not whole points`);
  if (values / 2 < minimumPoints) throw new Error(`${label} has ${values / 2} point(s), fewer than ${minimumPoints}`);
  return coded;
}
/** Refuses an asset whose coordinate lists the game's decoder would silently shorten. */
export function assertMapShape({ roads, areas, places, water }) {
  for (const [i, road] of roads.entries()) assertCodedPairs(`roads[${i}]`, road, 1, 2);
  for (const [i, area] of areas.entries()) {
    assertCodedPairs(`areas[${i}].label`, area.label, 0, 1);
    for (const [j, ring] of area.rings.entries()) assertCodedPairs(`areas[${i}].rings[${j}]`, ring, 0, 4);
  }
  for (const [i, place] of places.entries()) assertCodedPairs(`places[${i}].at`, place.at, 0, 1);
  for (const [i, ring] of water.entries()) assertCodedPairs(`water[${i}]`, ring, 0, 4);
}

export function buildMap(configPath = DEFAULT_CONFIG) {
  const config = readJson(configPath), errors = [];
  if (config.schema !== MAP_SCHEMA) errors.push(`schema must be ${MAP_SCHEMA}`);
  const bbox = config.bbox; if (!Array.isArray(bbox) || bbox.length !== 4 || !(bbox[0] < bbox[2] && bbox[1] < bbox[3])) errors.push('bbox must be [west, south, east, north]');
  if (errors.length) throw new Error(errors.join('\n'));
  const routes = legRoutes(config), nearRoute = routeNearness(routes, config.streetBufferM);
  const tol = config.toleranceM, seen = new Set(), byClass = ROAD_CLASSES.map(() => []);
  const addRoad = (feature, fromTown) => {
    const props = feature.properties ?? {}, cls = NRN_CLASS[props.ROADCLASS];
    if (!cls || (props.sourceId && seen.has(props.sourceId))) return;
    for (const line of lines(feature.geometry)) {
      const pts = ring2d(line); if (pts.length < 2 || !overlaps(bboxOf(pts), bbox)) continue;
      if (cls === 'street' && !(fromTown && pts.some(([lon, lat]) => nearRoute(lon, lat)))) continue;
      byClass[ROAD_CLASSES.indexOf(cls)].push(pts);
    }
    if (props.sourceId) seen.add(props.sourceId);
  };
  const tch = readJson(config.sources.highway.file);
  for (const feature of tch.features) addRoad(feature, false);
  const inventory = readJson(config.sources.streets.inventory);
  const towns = inventory.officialBoundaryExtractions.filter(t => /^bc-municipality-\d+$/.test(t.id));
  for (const town of towns) for (const feature of readJson(town.sourcePath).features) addRoad(feature, true);
  const roads = [];
  byClass.forEach((pieces, code) => {
    const toleranceM = ROAD_CLASSES[code] === 'street' || ROAD_CLASSES[code] === 'collector' ? tol.street : tol.highway;
    for (const line of chain(pieces)) { const coded = encode(simplify(line, toleranceM)); if (coded.length >= 4) roads.push([code, ...coded]); }
  });

  // Municipal boundaries: BC (legal administrative areas) and the City of Calgary.
  const areas = [];
  const addArea = (id, official, name, kind, geometry) => {
    const rings = [];
    for (const polygon of polygons(geometry)) for (const ring of polygon) {
      const pts = simplify(ring2d(ring), tol.boundary); if (pts.length >= 4) rings.push(pts);
    }
    if (!rings.length || !overlaps(bboxOf(rings.flat()), bbox)) return;
    const at = labelPoint(rings);
    areas.push({ id, name, kind, official, label: encode([at]), rings: rings.map(encode) });
  };
  for (const feature of readJson(config.sources.bcMunicipalities.file).features) {
    const props = feature.properties, { name, kind } = municipalityName(props.ADMIN_AREA_NAME);
    addArea(`bc-municipality-${props.LGL_ADMIN_AREA_ID}`, props.ADMIN_AREA_NAME, name, kind, feature.geometry);
  }
  const calgary = readJson(config.sources.calgary.file).features[0];
  addArea('ab-calgary', 'City of Calgary', 'Calgary', 'City', calgary.geometry);
  areas.sort((a, b) => a.id.localeCompare(b.id));

  // Community names: National Road Network place names on the highway, placed at the middle
  // of their highway pieces, unless a municipality of that name is drawn; stage checkpoints
  // with surveyed positions (BC Geographical Names) take those positions.
  const exclude = new RegExp(config.sources.places.excludeNames);
  const tchById = new Map(tch.features.map(f => [f.properties.sourceId, f]));
  const areaNames = new Set(areas.map(a => a.name));
  const labels = new Map();
  for (const town of inventory.townCandidates) {
    if (!['bc', 'ab'].includes(town.province) || exclude.test(town.sourceName) || areaNames.has(town.sourceName)) continue;
    const pts = town.sourceRoadIds.flatMap(id => tchById.get(id) ? lines(tchById.get(id).geometry).flat() : []);
    if (!pts.length) continue;
    const at = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    if (!overlaps([...at, ...at], bbox)) continue;
    labels.set(town.sourceName, { name: town.sourceName, at, source: 'nrn' });
  }
  for (const { leg } of routes) for (const place of leg.places ?? []) {
    if (!place.geo || areaNames.has(place.name)) continue;
    labels.set(place.name, { name: place.name, at: [place.geo.lon, place.geo.lat], source: 'bcgn' });
  }
  const places = [...labels.values()].sort((a, b) => a.name.localeCompare(b.name)).map(l => ({ name: l.name, at: encode([l.at]) }));

  // Water: the OpenStreetMap extract the roadside pipeline reads (scripts/osm/build-roadside.mjs), as closed rings
  // simplified to the boundary tolerance, drawn under the roads.
  const water = [], waterSeen = new Set();
  const waterTol = config.water?.toleranceM ?? tol.boundary;
  for (const dir of config.water?.rawDirs ?? []) for (const name of readdirSync(resolve(ROOT, dir)).filter(f => f.endsWith('.json.gz')).sort()) {
    const response = readJson(join(dir, name));
    for (const element of response.elements ?? []) {
      const key = `${element.type}:${element.id}`;
      if (element.id === undefined || waterSeen.has(key)) continue;
      const rings = waterRings([element]);
      if (!rings.length) continue;
      waterSeen.add(key);
      for (const ring of rings) {
        if (!overlaps(bboxOf(ring), bbox)) continue;
        const coded = encode(simplify(ring, waterTol));
        if (coded.length >= 8) water.push(coded);
      }
    }
  }

  const attribution = [...Object.values(config.sources).map(s => s.attribution), ...(config.water ? [config.water.attribution] : [])];
  const data = {
    schemaVersion: 2, id: config.id, quantum: QUANTUM, bbox,
    roadClasses: ROAD_CLASSES, attribution, water, roads, areas, places,
  };
  assertMapShape(data);
  const text = JSON.stringify(data) + '\n', sha256 = createHash('sha256').update(text).digest('hex');
  const file = `${config.id}-${sha256.slice(0, 16)}.json`;
  const counts = { water: water.length, waterVertices: water.reduce((n, r) => n + (r.length - 1) / 2, 0), roads: roads.length, roadVertices: roads.reduce((n, r) => n + (r.length - 1) / 2, 0), areas: areas.length, places: places.length };
  const module = `// Generated by scripts/minimap.mjs from ${configPath}. Do not edit;
// change the JSON file and run \`npm run map:build\`. See docs/MINIMAP.md.
import type { MapAssetDescriptor } from '../minimap-data';

export const HIGHWAY_1_MAP: MapAssetDescriptor = ${JSON.stringify({ url: config.assetUrlPrefix + file, sha256, bytes: Buffer.byteLength(text), attribution, counts }, null, 1)};
`;
  return { config, text, file, module, counts };
}

export function run(command, configPath = DEFAULT_CONFIG) {
  const { config, text, file, module, counts } = buildMap(configPath);
  const assetPath = resolve(ROOT, config.assetDir, file), modulePath = resolve(ROOT, config.generatedModule);
  const stale = [];
  if (!existsSync(assetPath) || readFileSync(assetPath, 'utf8') !== text) stale.push(join(config.assetDir, file));
  if (!existsSync(modulePath) || readFileSync(modulePath, 'utf8') !== module) stale.push(config.generatedModule);
  const old = existsSync(resolve(ROOT, config.assetDir)) ? readdirSync(resolve(ROOT, config.assetDir)).filter(f => f.startsWith(config.id + '-') && f !== file) : [];
  if (command === 'check') {
    if (old.length) stale.push(...old.map(f => join(config.assetDir, f) + ' (superseded)'));
    if (stale.length) throw new Error(`Corner map data is stale: ${stale.join(', ')}. Run npm run map:build.`);
    return counts;
  }
  mkdirSync(dirname(assetPath), { recursive: true }); mkdirSync(dirname(modulePath), { recursive: true });
  for (const f of old) rmSync(resolve(ROOT, config.assetDir, f));
  writeFileSync(assetPath, text); writeFileSync(modulePath, module);
  console.log(`${join(config.assetDir, file)} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KiB): ${JSON.stringify(counts)}`);
  return counts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') run(command, args.find(a => !a.startsWith('--')) ?? DEFAULT_CONFIG);
    else { console.error('usage: minimap.mjs build|check [config.json]'); process.exitCode = 2; }
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}

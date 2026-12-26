#!/usr/bin/env node
/**
 * Corner map generator.
 *
 *   node scripts/minimap.mjs build [tools/minimap/highway-1-map.json]
 *   node scripts/minimap.mjs check [tools/minimap/highway-1-map.json]
 *
 * Builds the data behind the HUD's corner map (src/ui/minimap.ts) from geography that is
 * already in the repository: the Trans-Canada Highway network and its ramps (National Road
 * Network), the main streets of the BC and Manitoba towns on the route plus every street there
 * within `streetBufferM` of a race stage (the town extractions of the National Road Network),
 * official municipal boundaries (BC, Manitoba and the City of Calgary) and community names
 * (National Road Network place names, BC Geographical Names for stage checkpoints, and the
 * Canadian Geographical Names Database east of Banff). Lines and rings are simplified in
 * metres, stored as delta-coded 1e-5 degree integers, and written to content-addressed JSON
 * files under `assetDir`, served at `assetUrlPrefix`: one for each region of the route, each
 * under `maxFileBytes`, and an outline of the country for the whole-stage view. The generated
 * module names the files with their SHA-256 so the game can verify them, and the longitude
 * each region is used up to.
 *
 * `build` writes the assets and the module; `check` fails when any is missing or stale
 * (tests/minimap-data.test.ts runs it). See docs/MINIMAP.md.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CONFIG = 'tools/minimap/highway-1-map.json';
export const MAP_SCHEMA = 'tcr-minimap/2';
export const QUANTUM = 1e-5;
/** Road classes in drawing order (index = class code in the asset). */
export const ROAD_CLASSES = ['street', 'collector', 'arterial', 'ramp', 'highway', 'freeway'];
const NRN_CLASS = {
  'Local / Street': 'street', 'Local / Strata': 'street', 'Local / Unknown': 'street',
  Collector: 'collector', Arterial: 'arterial', Ramp: 'ramp', 'Expressway / Highway': 'highway', Freeway: 'freeway',
};
const M_PER_DEG_LAT = 111_132;
const M_PER_DEG_LON_EQ = 111_320;

const cache = new Map();
const read = path => readFileSync(resolve(ROOT, path));
const readJson = path => JSON.parse(path.endsWith('.gz') ? gunzipSync(read(path)).toString('utf8') : read(path).toString('utf8'));
/** A source several regions share, read once a build. */
const shared = path => cache.get(path) ?? cache.set(path, readJson(path)).get(path);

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

/** Manitoba writes its names in capitals and without accents: "RM OF ST. FRANCOIS XAVIER". */
const SMALL_WORDS = new Set(['of', 'du', 'de', 'des', 'the']), ACCENTS = { FRANCOIS: 'François', TACHE: 'Taché' };
const manitobaCase = text => text.replace(/[\p{L}']+/gu, (word, at) => ACCENTS[word] ?? (at > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word === 'LA' && at > 0 ? 'la' : word === 'RM' ? 'Rural Municipality' : word[0] + word.slice(1).toLowerCase()));
export function manitobaMunicipality(official) {
  const name = manitobaCase(official).replace(/^(\S+.*?) Municipality$/, (whole, first) => /^Rural$/.test(first) ? whole : `Municipality of ${first}`);
  const match = /^(Rural Municipality|City|Town|Village|Municipality) of (.+)$/.exec(name);
  return { official: name, name: match?.[2] ?? name, kind: match?.[1] ?? 'Municipality' };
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

/** The same name in any spelling: "Belœil" and "Beloeil", "Grand-Sault" and "Grand Sault". */
const plainName = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const metres = (a, b) => Math.hypot((a[0] - b[0]) * M_PER_DEG_LON_EQ * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * M_PER_DEG_LAT);

/** A town's place on the map from its name on the road network: the middle of its highway pieces. */
function highwayPlace(tch, name) {
  const pts = tch.features.filter(f => [f.properties.L_PLACENAM, f.properties.R_PLACENAM].every(n => n && municipalityName(n).name === name)).flatMap(f => lines(f.geometry).flat());
  if (!pts.length) throw new Error(`The road network has no highway in ${name}`);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

/**
 * Community names along the route east of Banff. The names database also lists former towns and
 * parishes, often at their successor's position, so a name is taken when the road network still uses
 * it beside the highway, when it is a stage checkpoint, or when it is a community (not a
 * municipality, in the provinces that merged theirs) prominent enough for a regional map.
 */
function communityNames(config, tch, places) {
  const { communityRelevance, confirmWithinM, sameNameWithinM, provincesWithFormerNames } = config.names, onRoad = new Map();
  for (const feature of tch.features) {
    const props = feature.properties, at = lines(feature.geometry)[0]?.[0]; if (!at) continue;
    for (const placeName of new Set([props.L_PLACENAM, props.R_PLACENAM])) {
      if (!placeName || placeName === 'None') continue;
      const key = `${props.province} ${plainName(municipalityName(placeName).name)}`; (onRoad.get(key) ?? onRoad.set(key, []).get(key)).push(at);
    }
  }
  const checkpoints = new Map(places.filter(p => p.geo).map(p => [plainName(p.name), [p.geo.lon, p.geo.lat]]));
  const order = ['CITY', 'TOWN', 'VILG', 'HAM', 'UNP'], found = [];
  for (const [name, code, province, lat, lon, relevance] of shared(config.sources.names.file).places) {
    const at = [lon, lat], key = plainName(name), stop = checkpoints.get(key), former = provincesWithFormerNames.includes(province) && !['UNP', 'HAM'].includes(code);
    const current = !!onRoad.get(`${province} ${key}`)?.some(p => metres(p, at) < confirmWithinM), checkpoint = !!stop && metres(stop, at) < sameNameWithinM;
    if (!order.includes(code) || config.names.excludeNames.some(start => name.startsWith(start)) || !(current || checkpoint || relevance >= communityRelevance && !former)) continue;
    found.push({ name, at, city: code === 'CITY' && (current || !former), relevance, weight: (current || checkpoint ? 0 : 10) + order.indexOf(code) });
  }
  // Cities whose centre lies further from the road than the names were collected.
  for (const name of config.names.citiesOffTheRoad) found.push({ name, at: highwayPlace(tch, name), city: true, relevance: Infinity, weight: 0 });
  for (const place of places) if (place.geo) found.push({ name: place.name, at: [place.geo.lon, place.geo.lat], city: false, relevance: Infinity, weight: 9 });
  // One label for one place, however many of its past and present forms are listed.
  found.sort((a, b) => a.weight - b.weight || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const kept = [];
  for (const item of found) if (!kept.some(other => plainName(other.name) === plainName(item.name) && metres(other.at, item.at) < sameNameWithinM || metres(other.at, item.at) < 1)) kept.push(item);
  // Where labels would overlap the game draws the first: cities by prominence, then checkpoints and the rest.
  return kept.sort((a, b) => Number(b.city) - Number(a.city) || (a.relevance === b.relevance ? 0 : b.relevance - a.relevance) || (a.name < b.name ? -1 : 1));
}

function buildRegion(config, region, allRoutes) {
  const errors = [], bbox = region.bbox; if (!Array.isArray(bbox) || bbox.length !== 4 || !(bbox[0] < bbox[2] && bbox[1] < bbox[3])) errors.push(`${region.id}: bbox must be [west, south, east, north]`);
  const first = allRoutes.findIndex(r => r.leg.id === region.legs[0]), last = allRoutes.findIndex(r => r.leg.id === region.legs[1]);
  if (first < 0 || last < first) errors.push(`${region.id}: legs must name its first and last stage in road order`);
  if (errors.length) throw new Error(errors.join('\n'));
  const routes = allRoutes.slice(first, last + 1), nearRoute = routeNearness(routes, config.streetBufferM), uses = id => region.sources.includes(id);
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
  const tch = shared(config.sources.highway.file);
  for (const feature of tch.features) addRoad(feature, false);
  const inventory = shared(config.sources.streets.inventory);
  if (uses('streets')) for (const town of inventory.officialBoundaryExtractions.filter(t => /^bc-municipality-\d+$/.test(t.id))) for (const feature of readJson(town.sourcePath).features) addRoad(feature, true);
  if (uses('mbStreets')) for (const town of shared(config.sources.mbStreets.inventory).municipalities) for (const feature of readJson(town.sourcePath).features) addRoad(feature, true);
  const roads = [];
  byClass.forEach((pieces, code) => {
    const toleranceM = ROAD_CLASSES[code] === 'street' || ROAD_CLASSES[code] === 'collector' ? tol.street : tol.highway;
    for (const line of chain(pieces)) { const coded = encode(simplify(line, toleranceM)); if (coded.length >= 4) roads.push([code, ...coded]); }
  });

  // Municipal boundaries: BC (legal administrative areas), Manitoba and the City of Calgary.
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
  if (uses('bcMunicipalities')) for (const feature of readJson(config.sources.bcMunicipalities.file).features) {
    const props = feature.properties, { name, kind } = municipalityName(props.ADMIN_AREA_NAME);
    addArea(`bc-municipality-${props.LGL_ADMIN_AREA_ID}`, props.ADMIN_AREA_NAME, name, kind, feature.geometry);
  }
  if (uses('mbMunicipalities')) for (const feature of readJson(config.sources.mbMunicipalities.file).features) {
    const props = feature.properties, { official, name, kind } = manitobaMunicipality(props.MUNI_NAME);
    addArea(`mb-municipality-${props.MUNI_NO}`, official, name, kind, feature.geometry);
  }
  if (uses('calgary')) addArea('ab-calgary', 'City of Calgary', 'Calgary', 'City', readJson(config.sources.calgary.file).features[0].geometry);
  areas.sort((a, b) => a.id.localeCompare(b.id));

  // Community names: National Road Network place names on the highway, placed at the middle
  // of their highway pieces, unless a municipality of that name is drawn; stage checkpoints
  // with surveyed positions (BC Geographical Names) take those positions. East of Banff, the
  // names database.
  const areaNames = new Set(areas.map(a => a.name)), labels = new Map();
  if (uses('places')) {
    const exclude = new RegExp(config.sources.places.excludeNames), tchById = new Map(tch.features.map(f => [f.properties.sourceId, f]));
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
  }
  if (uses('names')) for (const item of communityNames(config, tch, allRoutes.flatMap(r => r.leg.places ?? []))) {
    if (!overlaps([...item.at, ...item.at], bbox) || areaNames.has(item.name)) continue;
    labels.set(`${item.name} ${item.at.join()}`, item);
  }
  const places = (uses('names') ? [...labels.values()] : [...labels.values()].sort((a, b) => a.name.localeCompare(b.name))).map(l => ({ name: l.name, at: encode([l.at]), ...(l.city ? { city: 1 } : {}) }));
  return { id: region.id, bbox, sources: region.sources, roads, areas, places };
}

/** The Trans-Canada Highway across the country in a few strokes, and its cities, for the whole-stage view. */
function buildOverview(config, routes) {
  const { overview } = config, tch = shared(config.sources.highway.file), byClass = ROAD_CLASSES.map(() => []);
  for (const feature of tch.features) {
    const cls = NRN_CLASS[feature.properties.ROADCLASS]; if (!['highway', 'freeway', 'arterial'].includes(cls)) continue;
    for (const line of lines(feature.geometry)) if (line.length > 1) byClass[ROAD_CLASSES.indexOf('highway')].push(ring2d(line));
  }
  const roads = [];
  for (const line of chain(byClass[ROAD_CLASSES.indexOf('highway')])) {
    let length = 0; for (let i = 1; i < line.length; i++) length += metres(line[i - 1], line[i]);
    if (length < overview.minLengthM) continue;
    roads.push([ROAD_CLASSES.indexOf('highway'), ...encode(simplify(line, overview.toleranceM))]);
  }
  const wanted = overview.cities.map(name => {
    const place = routes.flatMap(r => r.leg.places ?? []).find(p => p.name === name && p.geo), listed = shared(config.sources.names.file).places.find(p => p[0] === name && p[1] === 'CITY');
    if (listed) return { name, at: [listed[4], listed[3]] };
    return { name, at: place ? [place.geo.lon, place.geo.lat] : highwayPlace(tch, name) };
  });
  const box = bboxOf(routes.flatMap(r => r.points.filter((_, i) => i % 50 === 0)));
  return { id: overview.id, bbox: [Math.floor(box[0]), Math.floor(box[1]), Math.ceil(box[2]), Math.ceil(box[3])], sources: overview.sources, roads, areas: [], places: wanted.map(l => ({ name: l.name, at: encode([l.at]), city: 1 })) };
}

/** A region must hold the road it is used for with room for a view around the car, and the road must leave it once. */
function checkRegions(config, routes) {
  const errors = [], road = routes.flatMap(r => r.points), room = config.regionMarginM;
  config.regions.forEach((region, i) => {
    const from = i ? config.regions[i - 1].to : -180; if (!(region.to > from)) errors.push(`${region.id}: regions must follow each other eastward`);
    let left = false;
    for (const [lon, lat] of road) {
      if (lon >= region.to) { left = true; continue; }
      if (lon < from) continue;
      if (left) { errors.push(`${region.id}: the road crosses ${region.to} more than once`); break; }
      // South of 49 N in the west there is nothing to draw: the sources end at the border.
      const [w, s, e, n] = region.bbox, k = M_PER_DEG_LON_EQ * Math.cos(lat * Math.PI / 180), south = s < 49 && lon < -95.2 ? Infinity : (lat - s) * M_PER_DEG_LAT;
      if (Math.min((lon - w) * k, (e - lon) * k, south, (n - lat) * M_PER_DEG_LAT) < room) { errors.push(`${region.id}: the road at ${lon.toFixed(2)}, ${lat.toFixed(2)} is less than ${room / 1000} km inside its bbox`); break; }
    }
  });
  if (errors.length) throw new Error(errors.join('\n'));
}

export function buildMap(configPath = DEFAULT_CONFIG) {
  const config = readJson(configPath);
  if (config.schema !== MAP_SCHEMA) throw new Error(`schema must be ${MAP_SCHEMA}`);
  const routes = legRoutes(config); checkRegions(config, routes);
  const files = [...config.regions.map(region => buildRegion(config, region, routes)), buildOverview(config, routes)].map(({ id, bbox, sources, roads, areas, places }) => {
    const attribution = sources.map(source => config.sources[source].attribution);
    const text = JSON.stringify({ schemaVersion: 1, id, quantum: QUANTUM, bbox, roadClasses: ROAD_CLASSES, attribution, roads, areas, places }) + '\n';
    const sha256 = createHash('sha256').update(text).digest('hex'), bytes = Buffer.byteLength(text);
    if (bytes > config.maxFileBytes) throw new Error(`${id} is ${bytes} bytes, more than ${config.maxFileBytes}: split the region`);
    const counts = { roads: roads.length, roadVertices: roads.reduce((n, r) => n + (r.length - 1) / 2, 0), areas: areas.length, places: places.length };
    return { id, text, sha256, bytes, sources, counts, file: `${id}-${sha256.slice(0, 16)}.json` };
  });
  cache.clear();
  const used = [...new Set(files.flatMap(f => f.sources))];
  const descriptor = f => `{\n url: '${config.assetUrlPrefix}${f.file}', sha256: '${f.sha256}', bytes: ${f.bytes},\n attribution: [${f.sources.map(s => `SOURCES.${s}`).join(', ')}],\n counts: ${JSON.stringify(f.counts).replace(/"/g, '').replace(/([:,])/g, '$1 ')},\n}`;
  const module = `// Generated by scripts/minimap.mjs from ${configPath}. Do not edit;
// change the JSON file and run \`npm run map:build\`. See docs/MINIMAP.md.
import type { MapAssetDescriptor } from '../minimap-data';
import type { MapRegion } from '../minimap-regions';

const SOURCES = ${JSON.stringify(Object.fromEntries(used.map(s => [s, config.sources[s].attribution])), null, 1)};
/** Horseshoe Bay to Banff. */
export const HIGHWAY_1_MAP: MapAssetDescriptor = ${descriptor(files[0])};
/** Every region in road order; a region is used up to its eastern longitude \`to\`. */
export const HIGHWAY_1_MAP_REGIONS: readonly MapRegion[] = [
${config.regions.map((region, i) => `{ to: ${region.to}, map: ${i ? descriptor(files[i]) : 'HIGHWAY_1_MAP'} },`).join('\n')}
];
/** The whole route in outline, for the STAGE view. */
export const HIGHWAY_1_OVERVIEW: MapAssetDescriptor = ${descriptor(files.at(-1))};
/** What the corner map is drawn from, for the credits. */
export const HIGHWAY_1_MAP_ATTRIBUTION: readonly string[] = Object.values(SOURCES);
`;
  return { config, files, module };
}

export function run(command, configPath = DEFAULT_CONFIG) {
  const { config, files, module } = buildMap(configPath), dir = resolve(ROOT, config.assetDir), modulePath = resolve(ROOT, config.generatedModule);
  const names = new Set(files.map(f => f.file)), stale = files.filter(f => !existsSync(join(dir, f.file)) || readFileSync(join(dir, f.file), 'utf8') !== f.text).map(f => join(config.assetDir, f.file));
  if (!existsSync(modulePath) || readFileSync(modulePath, 'utf8') !== module) stale.push(config.generatedModule);
  const old = existsSync(dir) ? readdirSync(dir).filter(f => files.some(({ id }) => f.startsWith(id + '-')) && !names.has(f)) : [];
  const counts = Object.fromEntries(files.map(f => [f.id, f.counts]));
  if (command === 'check') {
    if (old.length) stale.push(...old.map(f => join(config.assetDir, f) + ' (superseded)'));
    if (stale.length) throw new Error(`Corner map data is stale: ${stale.join(', ')}. Run npm run map:build.`);
    return counts;
  }
  mkdirSync(dir, { recursive: true }); mkdirSync(dirname(modulePath), { recursive: true });
  for (const f of old) rmSync(join(dir, f));
  for (const f of files) { writeFileSync(join(dir, f.file), f.text); console.log(`${join(config.assetDir, f.file)} (${(f.bytes / 1024).toFixed(0)} KiB): ${JSON.stringify(f.counts)}`); }
  writeFileSync(modulePath, module);
  return counts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') run(command, args.find(a => !a.startsWith('--')) ?? DEFAULT_CONFIG);
    else { console.error('usage: minimap.mjs build|check [config.json]'); process.exitCode = 2; }
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}

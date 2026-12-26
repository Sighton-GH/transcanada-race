#!/usr/bin/env node
/**
 * Companion files of the sections beyond Banff: what stands beside the road there, as data that
 * is loaded with the section's package instead of code in the main bundle (docs/CORRIDOR-TOOLS.md).
 *
 *   npm run companions:build [-- <id>... | --all]    writes what is missing or out of date
 *   npm run companions:check [-- <id>...] [--full] [--strict]
 *   node scripts/section-companions.mjs stations <id>... [--adopt]
 *                                                    fuel stations OpenStreetMap maps beside the road;
 *                                                    --adopt moves the section's stops to them
 *
 * `build` writes, for each section,
 *   assets/geodata/hwy1-<id>/world/companions-<sha16>.json   planting, ground, land-use index
 *   assets/geodata/hwy1-<id>/world/osm-roadside/*.json       mapped water and buildings
 * and one module with the fuel stops of all sections (src/world/generated/hwy1-east-stations.ts).
 * It uses the compilers of the older sections: vegetation-stretches.mjs, canyon-scenery.mjs,
 * osm/build-roadside.mjs and fuel-stations.mjs, on inputs put together by section-inputs.mjs.
 *
 * Land use and buildings need the section's whole OpenStreetMap download
 * (assets/geodata/osm-roadside/hwy1-<id>/raw). While it is incomplete the section is built with
 * its modelled planting and no buildings, and the command says so; run it again when the
 * download has finished. `check` recomputes planting, ground and fuel stops and compares the
 * land use by the hashes of what it was made from; `--full` compiles it again as well, and
 * `--strict` also fails for sections whose download is complete but not compiled yet.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { validateVegetation, vegetationBody } from './vegetation-stretches.mjs';
import { manifestSha, sceneryBody, validateScenery } from './canyon-scenery.mjs';
import { compile, validateConfig } from './osm/build-roadside.mjs';
import { RAW_SCHEMA, RouteLine, RouteProjector, metresPerDegree } from './osm/roadside-common.mjs';
import { resolveStations } from './fuel-stations.mjs';
import { ROOT, companionFile, readCompanions, roadsideConfig, scenerySpec, sectionIds, sectionPaths, vegetationSpec, without } from './section-inputs.mjs';

export const COMPANIONS_SCHEMA = 'tcr-section-companions/1';
export const STATIONS_MODULE = 'src/world/generated/hwy1-east-stations.ts';
/** Changes when the land-use step makes something else of the same inputs, so `check` asks for a rebuild. */
const ROADSIDE_VERSION = 3;
/** Fuel stops keep this far from a section's ends: the road there belongs to two packages. */
export const STATION_JOIN_M = 1000;
/** ...and this far from a bridge or tunnel, before and after (the services sign stands 120 m before the stop). */
export const STATION_STRUCTURE_M = [200, 60];

const sha256 = data => createHash('sha256').update(data).digest('hex');
const readJson = path => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

// ---- The road's whole width --------------------------------------------------------------
/** The paint margins, shoulders and verges of src/world/carriageway.ts, metres. */
const INSIDE_SHOULDER_M = 1.2, OUTSIDE_M = 4;
/** The narrowest median the game draws: a concrete barrier (carriageway.ts BARRIER_MEDIAN_GAP_M). */
const BARRIER_GAP_M = 1.1;
/** A divided section opens and closes over a taper: treat the road beside it as divided too. */
const SPAN_TAPER_M = 400;

/**
 * Where the road ends on each side: metres from the package's centreline to the outer verge,
 * across the median and the mirrored carriageway on the left where the road is divided. It never
 * says less than the game draws (src/world/medians.ts), and at most two or three metres more.
 */
export function roadEdges(route) {
  const line = new RouteLine(route), gaps = route.corridor?.medianGaps ?? [], spans = route.dividedSpans ?? [];
  const gapAt = c => Math.max(BARRIER_GAP_M, surveyed(c)), surveyed = c => {
    if (!gaps.length) return 0;
    let lo = 0, hi = gaps.length - 1;
    if (c <= gaps[0][0]) return gaps[0][1];
    if (c >= gaps[hi][0]) return gaps[hi][1];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (gaps[mid][0] <= c) lo = mid; else hi = mid; }
    const [a, x] = gaps[lo], [b, y] = gaps[hi];
    return x + (y - x) * (c - a) / Math.max(1e-6, b - a);
  };
  const divided = c => spans.some(([from, to]) => c >= from - SPAN_TAPER_M && c <= to + SPAN_TAPER_M);
  return {
    line, gapAt, divided,
    /** Metres from the centreline to the outer verge edge on a side (-1 left, 1 right). */
    edgeM(side, chainage) {
      const width = line.at(chainage).width, own = width / 2 + OUTSIDE_M;
      return side < 0 && divided(chainage) ? own + width + 2 * INSIDE_SHOULDER_M + gapAt(chainage) : own;
    },
  };
}

// ---- Buildings --------------------------------------------------------------------------
/** A lon/lat ring as [x, y] metres about its first point, and back. */
function metric(ring) {
  const lon0 = ring[0], lat0 = ring[1], k = metresPerDegree(lat0), pts = [];
  for (let i = 0; i < ring.length; i += 2) pts.push([(ring[i] - lon0) * k.lon, (ring[i + 1] - lat0) * k.lat]);
  return { pts, lonLat: ([x, y]) => ({ lon: lon0 + x / k.lon, lat: lat0 + y / k.lat }) };
}
function areaOf(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }

/** The ring without corners that lie within `toleranceM` of a straight wall; never fewer than four corners. */
export function simplifyRing(ring, toleranceM) {
  const { pts } = metric(ring), keep = pts.map(() => true);
  if (pts.length <= 4 || !(toleranceM > 0)) return ring;
  let left = pts.length;
  for (;;) {
    let best = toleranceM, at = -1;
    for (let i = 0; i < pts.length; i++) {
      if (!keep[i]) continue;
      let a = i, b = i;
      do a = (a + pts.length - 1) % pts.length; while (!keep[a]);
      do b = (b + 1) % pts.length; while (!keep[b]);
      const dx = pts[b][0] - pts[a][0], dy = pts[b][1] - pts[a][1], d = Math.hypot(dx, dy);
      // Corners between the two that were dropped before count as well: walls must not creep.
      let off = 0;
      for (let k = (a + 1) % pts.length; k !== b; k = (k + 1) % pts.length) off = Math.max(off, d < 1e-9 ? Math.hypot(pts[k][0] - pts[a][0], pts[k][1] - pts[a][1]) : Math.abs((pts[k][0] - pts[a][0]) * dy - (pts[k][1] - pts[a][1]) * dx) / d);
      if (off < best) { best = off; at = i; }
    }
    if (at < 0 || left <= 4) break;
    keep[at] = false; left--;
  }
  return ring.filter((_, i) => keep[i >> 1]);
}

/** How far (metres) a ring stays clear of the road's outer verges; negative when any wall lies on the road or in its median. */
export function clearOfRoad(ring, projector, edges) {
  const { pts, lonLat } = metric(ring);
  let clear = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let k = 0; k < n; k++) {
      const p = lonLat([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]), at = projector.project(p.lon, p.lat);
      if (at) clear = Math.min(clear, at.distance - edges.edgeM(at.lateral < 0 ? -1 : 1, at.chainage));
    }
  }
  return clear;
}

/** Share of a ring's outline (points every 4 m at most) that lies in mapped water. */
export function shareInWater(ring, landAt) {
  const { pts, lonLat } = metric(ring);
  let wet = 0, all = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let k = 0; k < n; k++) { const p = lonLat([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); all++; if (landAt(p.lon, p.lat) === 'water') wet++; }
  }
  return wet / all;
}
/** Boathouses and buildings on piers: more of the outline than this in the water, and the building is left out (the game draws no piers). */
const MAX_SHARE_IN_WATER = .2;

/**
 * The buildings a section keeps. None that comes nearer than `clearOfVergeM` to the outer verge
 * of either carriageway, that stands in mapped water, or whose place on the road is past the
 * section's end (the neighbour has it); and in each streamed tile no more than `maxPerTile` with `maxCornersPerTile` corners.
 * Where a city has more, the ones seen best from the road stay: near it, large or tall, and
 * houses before the garages and sheds behind them.
 */
export function keepBuildings(buildings, projector, edges, cfg, tiles, counts = {}, landAt = () => null) {
  const drop = rule => { counts[rule] = (counts[rule] ?? 0) + 1; return false; }, length = edges.line.length;
  const kept = buildings.filter(b => {
    if (b.chainage <= 0 || b.chainage >= Math.floor(length * 10) / 10) return drop('beyondSection');
    if (clearOfRoad(b.ring, projector, edges) < cfg.clearOfVergeM) return drop('onRoad');
    return shareInWater(b.ring, landAt) <= MAX_SHARE_IN_WATER || drop('inWater');
  }).map(b => ({ ...b, ring: simplifyRing(b.ring, cfg.simplifyM) }));
  const out = [];
  for (const tile of tiles) {
    const mine = kept.filter(b => b.chainage >= tile.startChainage && b.chainage < tile.endChainage).map(b => {
      const area = areaOf(metric(b.ring).pts);
      return { b, rank: Math.abs(b.lateral) - 1.6 * Math.sqrt(area) - 2.5 * b.heightM + (b.use === 'garage' || b.use === 'shed' ? 45 : 0) };
    }).sort((p, q) => p.rank - q.rank || p.b.id.localeCompare(q.b.id));
    let corners = 0, n = 0;
    for (const { b } of mine) {
      const c = b.ring.length / 2;
      if (n >= cfg.maxPerTile || corners + c > cfg.maxCornersPerTile) { drop('tileFull'); continue; }
      n++; corners += c; out.push(b);
    }
  }
  return out.sort((a, b) => a.chainage - b.chainage || a.id.localeCompare(b.id));
}

/** The limits a section's buildings are held to (its roadside config, `buildings`). */
export function buildingLimits(id) { return roadsideConfig(id).buildings; }

// ---- OpenStreetMap downloads ------------------------------------------------------------
/** The chunk files of a section's download, and what is still missing of it ('' when complete). */
export function rawState(paths, length) {
  const dir = resolve(ROOT, paths.rawDir), files = existsSync(dir) ? readdirSync(dir).filter(n => /^chunk-\d{3}\.json\.gz$/.test(n)).sort() : [];
  const chunks = [];
  for (const name of files) {
    let record;
    // A file another process is still writing does not unpack; it counts as missing.
    try { record = JSON.parse(gunzipSync(readFileSync(join(dir, name))).toString('utf8')); } catch { return { files, chunks, missing: `${name} cannot be read (still being written?)` }; }
    if (record.schema !== RAW_SCHEMA || record.routeId !== paths.routeId || !Array.isArray(record.elements)) return { files, chunks, missing: `${name} is not a raw OpenStreetMap response for ${paths.routeId}` };
    chunks.push({ name, ...record });
  }
  let reached = 0;
  for (const c of [...chunks].sort((a, b) => a.fromM - b.fromM)) { if (c.fromM > reached + 1) break; reached = Math.max(reached, c.toM); }
  return { files, chunks, missing: reached >= length - 1 ? '' : `${chunks.length} chunks saved, mapped to km ${(reached / 1000).toFixed(1)} of ${(length / 1000).toFixed(1)}` };
}

/** The hash of everything the land-use step reads. */
function roadsideInputs(paths, config, route, files) {
  return sha256(JSON.stringify({
    version: ROADSIDE_VERSION, rules: without(config, 'reportFile', 'assetDir'), route: paths.routeFile, corridor: route.corridor?.medianGaps ?? null, manifest: sha256(readFileSync(resolve(ROOT, paths.manifestFile))),
    raw: files.map(name => [name, sha256(readFileSync(resolve(ROOT, paths.rawDir, name)))]),
  }));
}

/** Land use, mapped water and buildings of one section, compiled in memory. */
export function compileRoadside(config, route, tiles, chunks) {
  const edges = roadEdges(route), counts = {};
  const out = compile(config, route, chunks, [], {
    innerM: (side, c) => edges.edgeM(side, c) + (side < 0 ? config.sampling.nearLeftM : config.sampling.nearRightM),
    keepBuildings: (buildings, projector, landAt) => keepBuildings(buildings, projector, edges, config.buildings, tiles, counts, landAt),
  });
  return { ...out, dropped: counts };
}
const noRoadside = config => ({ routeId: config.routeId, available: false, osm: false, attribution: config.attribution, osmBase: null, asset: null, counts: { overrides: 0, waterRows: 0, buildings: 0 }, overrides: [] });

// ---- Building and checking a section ----------------------------------------------------
/** A section's planting and ground, validated: everything of its companion file but the land use. */
export function modelledPart(id) {
  const paths = sectionPaths(id), route = readJson(paths.routeFile), vegetation = vegetationSpec(id, paths), scenery = scenerySpec(id, paths), config = roadsideConfig(id, paths);
  const errors = [
    ...validateVegetation(vegetation, route).map(e => `${paths.vegetation}: ${e}`), ...validateScenery(scenery, route).map(e => `${paths.scenery}: ${e}`),
    ...validateConfig(config, route, vegetation).map(e => `${paths.roadside}: ${e}`),
  ];
  if (errors.length) throw new Error(`section ${id} is not valid:\n- ${errors.join('\n- ')}`);
  return { paths, route, config, vegetation: vegetationBody(vegetation), scenery: { ...sceneryBody(scenery, manifestSha(scenery)), riverLevels: [] } };
}

const companionText = (routeId, vegetation, scenery, roadside) => JSON.stringify({ schema: COMPANIONS_SCHEMA, routeId, vegetation, scenery, roadside });

/** The compiled land use on disk, when it was made from the inputs that are there now. */
function currentRoadside(paths, inputs) {
  if (!existsSync(resolve(ROOT, paths.reportFile))) return null;
  const report = readJson(paths.reportFile), asset = report.index?.asset;
  if (report.inputs !== inputs || !asset) return null;
  const file = resolve(ROOT, paths.assetDir, asset.url.split('/').at(-1));
  return existsSync(file) && sha256(readFileSync(file)) === asset.sha256 ? report.index : null;
}

export function buildSection(id, { log = console.log, force = false } = {}) {
  const { paths, route, config, vegetation, scenery } = modelledPart(id), state = rawState(paths, route.points.at(-1).chainage);
  let roadside, note;
  if (state.missing) {
    // Land use compiled before stays when its download has since been moved away or is being fetched again.
    const had = readCompanions(paths)?.roadside, asset = had?.available ? resolve(ROOT, paths.assetDir, had.asset.url.split('/').at(-1)) : null;
    const keep = asset !== null && existsSync(asset) && sha256(readFileSync(asset)) === had.asset.sha256;
    roadside = keep ? had : noRoadside(config);
    note = `${keep ? 'kept the land use and buildings compiled before' : 'no land use or buildings yet'}, the OpenStreetMap download is incomplete (${state.missing})`;
  }
  else {
    const inputs = roadsideInputs(paths, config, route, state.files);
    roadside = force ? null : currentRoadside(paths, inputs);
    if (roadside) note = 'land use and buildings unchanged';
    else {
      const out = compileRoadside(config, route, readJson(paths.manifestFile).tiles, state.chunks), dir = resolve(ROOT, paths.assetDir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, out.assetName), out.assetText);
      for (const name of readdirSync(dir)) if (name.startsWith(`${paths.assetPrefix}-`) && name.endsWith('.json') && name !== out.assetName) unlinkSync(join(dir, name));
      mkdirSync(dirname(resolve(ROOT, paths.reportFile)), { recursive: true });
      writeFileSync(resolve(ROOT, paths.reportFile), `${JSON.stringify({ ...out.report, dropped: out.dropped, inputs, index: out.index }, null, 1)}\n`);
      roadside = out.index;
      note = `${out.summary.cellsClassified} of ${out.summary.cells} land-use cells, ${out.summary.buildings} buildings (${Object.entries(out.dropped).map(([k, n]) => `${k} ${n}`).join(', ') || 'none left out'})`;
    }
  }
  const text = companionText(paths.routeId, vegetation, scenery, roadside), name = `companions-${sha256(text).slice(0, 16)}.json`, world = resolve(ROOT, paths.world);
  const stale = readdirSync(world).filter(n => /^companions-[0-9a-f]{16}\.json$/.test(n) && n !== name), wrote = !existsSync(join(world, name));
  if (wrote) writeFileSync(join(world, name), text);
  for (const n of stale) unlinkSync(join(world, n));
  log(`${id}: ${wrote ? 'wrote' : 'unchanged'} ${name} (${Math.round(text.length / 1024)} KB); ${note}`);
  return { id, name, complete: !state.missing, roadside };
}

/** Problems with a section's companion file, and whether a finished download is still waiting to be compiled. */
export function checkSection(id, { full = false } = {}) {
  let part;
  try { part = modelledPart(id); } catch (error) { return { errors: [error instanceof Error ? error.message : String(error)], pending: false }; }
  const { paths, route, config, vegetation, scenery } = part, errors = [], file = companionFile(paths.world);
  if (!file) return { errors: [`${id}: ${paths.world} must hold one companions file; run npm run companions:build -- ${id}`], pending: false };
  const bytes = readFileSync(resolve(ROOT, paths.world, file)), have = readCompanions(paths);
  if (file !== `companions-${sha256(bytes).slice(0, 16)}.json`) errors.push(`${id}: ${file} is not named by its content`);
  if (bytes.toString('utf8') !== companionText(paths.routeId, vegetation, scenery, have.roadside)) errors.push(`${id}: ${file} is out of date with tools/vegetation, tools/scenery or the terrain; run npm run companions:build -- ${id}`);
  const state = rawState(paths, route.points.at(-1).chainage);
  if (!have.roadside.available) return { errors, pending: !state.missing };
  const asset = resolve(ROOT, paths.assetDir, have.roadside.asset.url.split('/').at(-1));
  if (!existsSync(asset) || sha256(readFileSync(asset)) !== have.roadside.asset.sha256) errors.push(`${id}: the roadside file ${have.roadside.asset.url} is missing or damaged`);
  // Without the raw download (it is not needed to play) the compiled land use stands as it is.
  if (state.files.length && !state.missing) {
    if (JSON.stringify(currentRoadside(paths, roadsideInputs(paths, config, route, state.files))) !== JSON.stringify(have.roadside)) errors.push(`${id}: land use and buildings are out of date with ${paths.roadside}, the package or the download; run npm run companions:build -- ${id}`);
    else if (full && JSON.stringify(compileRoadside(config, route, readJson(paths.manifestFile).tiles, state.chunks).index) !== JSON.stringify(have.roadside)) errors.push(`${id}: compiling the land use again gives something else`);
  }
  return { errors, pending: false };
}

// ---- Fuel stops --------------------------------------------------------------------------
/** The fuel stops of a section, validated by the rules of every section and the ones for joined packages. */
export function sectionStations(id) {
  const paths = sectionPaths(id), route = readJson(paths.routeFile), spec = readJson(paths.stations), { errors, stations } = resolveStations(spec, route, { joinClearanceM: STATION_JOIN_M, structureClearanceM: STATION_STRUCTURE_M });
  return { paths, route, spec, errors: errors.map(e => `${paths.stations}: ${e}`), stations };
}

/** The one module with the fuel stops of all sections beyond Banff (expanded by src/world/fuel-stations.ts). */
export function stationsModuleText(ids = sectionIds()) {
  const errors = [], rows = [];
  for (const id of ids) {
    const { spec, errors: problems, stations } = sectionStations(id);
    errors.push(...problems);
    rows.push(` ['${id}', ${spec.maxGapM}, [${stations.map(s => JSON.stringify([s.id, s.chainageM, s.place, s.services.map(v => v[0]).join(''), ...(s.exit ? [s.exit] : [])])).join(', ')}]],`);
  }
  if (errors.length) throw new Error(`fuel stops are not valid:\n- ${errors.join('\n- ')}`);
  return [
    '// Generated by scripts/section-companions.mjs from tools/fuel/hwy1-<id>-stations.json (the sections beyond',
    '// Banff). Do not edit; change the JSON files and run `npm run companions:build`. All of them are in the main',
    '// bundle because the game asks for every stop of the race at the start; evidence and sources stay in the JSON.',
    '// Stops at mapped stations: (c) OpenStreetMap contributors, Open Database License (ODbL) 1.0.',
    "import type { CompactStations } from '../fuel-stations';",
    '',
    "/** [section, maxGapM, [id, chainage in the section, place, services ('f' fuel, 'e' electric), exit?]]. */",
    'export const HWY1_EAST_STATIONS: readonly CompactStations[] = [',
    ...rows,
    '];',
    '',
  ].join('\n');
}

function writeStations(write) {
  const text = stationsModuleText(), path = resolve(ROOT, STATIONS_MODULE), current = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (current === text) { console.log(`${STATIONS_MODULE} is current`); return; }
  if (!write) throw new Error(`${STATIONS_MODULE} is out of date; run npm run companions:build`);
  writeFileSync(path, text); console.log(`wrote ${STATIONS_MODULE}`);
}
/** True when the fuel module matches the station files. Used by the tests. */
export function stationsModuleIsCurrent() { return existsSync(resolve(ROOT, STATIONS_MODULE)) && readFileSync(resolve(ROOT, STATIONS_MODULE), 'utf8') === stationsModuleText(); }

/**
 * Mapped fuel stations beside a section: every amenity=fuel of its OpenStreetMap download within
 * `reachM` of the road, and whether a stop could stand there (`usable`).
 */
export function proposeStations(id, reachM = 400) {
  const { paths, route, stations } = sectionStations(id), length = route.points.at(-1).chainage, state = rawState(paths, length);
  const projector = new RouteProjector(new RouteLine(route)), seen = new Set(), out = [];
  for (const el of state.chunks.flatMap(c => c.elements)) {
    if (el.tags?.amenity !== 'fuel' || seen.has(`${el.type}/${el.id}`)) continue;
    seen.add(`${el.type}/${el.id}`);
    const pts = el.type === 'node' ? [el] : (el.geometry ?? []).filter(Boolean), at = pts.length ? projector.project(pts.reduce((s, p) => s + p.lon, 0) / pts.length, pts.reduce((s, p) => s + p.lat, 0) / pts.length) : null;
    if (!at || at.distance > reachM) continue;
    const c = Math.round(at.chainage), near = stations.map(s => ({ s, d: Math.abs(s.chainageM - c) })).sort((a, b) => a.d - b.d)[0];
    const structure = route.points.some(p => p.structure !== 'road' && p.chainage > c - STATION_STRUCTURE_M[0] && p.chainage < c + STATION_STRUCTURE_M[1]);
    out.push({ osm: `${el.type}/${el.id}`, chainageM: c, lateralM: Math.round(at.lateral), usable: c >= STATION_JOIN_M && c <= length - STATION_JOIN_M && !structure, nearestStop: near ? { id: near.s.id, metres: near.d } : null });
  }
  return { missing: state.missing, stations: out.sort((a, b) => a.chainageM - b.chainageM) };
}

/** A modelled stop moves to a mapped station no farther along the road than this, metres. */
const ADOPT_REACH_M = 6000;
/**
 * Moves each stop of a section to a fuel station OpenStreetMap maps near it, and says so in its
 * evidence: the nearest usable one, those on the right of the road first (the game draws every
 * stop on the right). Which places have a stop does not change, and a stop with no mapped
 * station near it, or one whose move would break the spacing rules, stays where it is.
 */
export function adoptStations(id) {
  const { paths, route, spec, errors } = sectionStations(id), { missing, stations: mapped } = proposeStations(id);
  if (errors.length) throw new Error(errors.join('\n'));
  if (missing) throw new Error(`${id}: the OpenStreetMap download is incomplete (${missing})`);
  const rules = { joinClearanceM: STATION_JOIN_M, structureClearanceM: STATION_STRUCTURE_M }, moved = [];
  let stations = spec.stations;
  for (const [i, stop] of stations.entries()) {
    const near = mapped.filter(m => m.usable && Math.abs(m.chainageM - stop.chainageM) <= ADOPT_REACH_M)
      .sort((a, b) => cost(a) - cost(b) || a.chainageM - b.chainageM);
    function cost(m) { return Math.abs(m.chainageM - stop.chainageM) + 3 * Math.abs(m.lateralM) + (m.lateralM < 0 ? 400 : 0); }
    for (const m of near) {
      const next = stations.map((s, k) => k === i ? { ...s, chainageM: m.chainageM, evidence: `OpenStreetMap maps a fuel station here (${m.osm}, ${Math.abs(m.lateralM)} m ${m.lateralM < 0 ? 'left' : 'right'} of the road); the stop drawn on the right shoulder is modelled${s.services.includes('electric') ? ', and so is its charger' : ''}` } : s);
      if (resolveStations({ ...spec, stations: next }, route, rules).errors.length) continue;
      stations = next; moved.push(`${stop.place} ${m.chainageM - stop.chainageM >= 0 ? '+' : ''}${m.chainageM - stop.chainageM} m`);
      break;
    }
  }
  const credit = 'Mapped fuel stations: © OpenStreetMap contributors, Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright';
  const next = { ...spec, licences: [...spec.licences.filter(l => l !== credit), ...(stations.some(s => s.evidence.startsWith('OpenStreetMap')) ? [credit] : [])], stations };
  // One station per line, as the files are written.
  const text = JSON.stringify({ ...next, stations: [] }, null, 2).replace(/"stations": \[\]/, () => `"stations": [\n${stations.map(s => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]`);
  writeFileSync(resolve(ROOT, paths.stations), `${text}\n`);
  return moved;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2), flags = new Set(args.filter(a => a.startsWith('--'))), named = args.filter(a => !a.startsWith('--')).map(a => a.replace(/^hwy1-/, '')), all = sectionIds();
  try {
    for (const id of named) if (!all.includes(id)) throw new Error(`unknown section ${id}; sections: ${all.join(', ')}`);
    const ids = named.length ? named : all;
    if (command === 'build') {
      // One broken section must not keep the others from being built.
      const failed = [], waiting = [];
      for (const id of ids) try { if (!buildSection(id, { force: flags.has('--force') }).complete) waiting.push(id); } catch (error) { failed.push(id); console.error(error instanceof Error ? error.message : error); }
      writeStations(true);
      if (waiting.length) console.log(`${waiting.length} of ${ids.length} sections have no land use and buildings yet (download incomplete): ${waiting.join(', ')}. Run this again when it has finished.`);
      if (failed.length) throw new Error(`failed: ${failed.join(', ')}`);
    } else if (command === 'check') {
      const errors = [], pending = [];
      for (const id of ids) { const r = checkSection(id, { full: flags.has('--full') }); errors.push(...r.errors); if (r.pending) pending.push(id); }
      try { writeStations(false); } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
      if (pending.length) (flags.has('--strict') ? errors : { push: m => console.log(m) }).push(`download complete but not compiled: ${pending.join(', ')}; run npm run companions:build`);
      if (errors.length) throw new Error(errors.join('\n'));
      console.log(`companion files of ${ids.length} sections match their inputs`);
    } else if (command === 'stations' && flags.has('--adopt')) {
      for (const id of ids) try { console.log(`${id}: ${adoptStations(id).join(', ') || 'no mapped station near its stops'}`); } catch (error) { if (named.length) throw error; console.log(error instanceof Error ? error.message : error); }
      writeStations(true);
    } else if (command === 'stations' && named.length) {
      for (const id of ids) { const { missing, stations } = proposeStations(id); console.log(`${id}${missing ? ` (download incomplete: ${missing})` : ''}`); for (const s of stations) console.log(` ${JSON.stringify(s)}`); }
    } else { console.error('usage: section-companions.mjs build|check [<id>...|--all] [--force|--full|--strict] | stations <id>... [--adopt]'); process.exitCode = 2; }
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}

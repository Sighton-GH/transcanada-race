#!/usr/bin/env node
/**
 * Canyon scenery generator: which ground covers the terrain beside each stretch of a packaged
 * route (rock, talus, forest floor, dry grass, sagebrush) and where a river runs beside it.
 *
 *   node scripts/canyon-scenery.mjs build [tools/scenery/hwy1-hope-cache-creek.json]
 *   node scripts/canyon-scenery.mjs check [tools/scenery/hwy1-hope-cache-creek.json]
 *
 * `build` validates the JSON against its route, derives each river's water level from the
 * route's streamed terrain (the level at which the valley beside the road holds the river's
 * width of water, never rising downstream) and writes src/world/generated/<name>-scenery.ts.
 * `check` fails when the JSON is invalid or the generated module is out of date with the JSON
 * or with the streaming manifest it was derived from (the test suite runs the light check).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { LocalFrame } from './hwy1/geo.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SPEC = 'tools/scenery/hwy1-hope-cache-creek.json';
export const SCHEMA = 'tcr-scenery/1';
export const GROUND_TEXTURES = ['forrest_ground_01', 'gravel_ground_01'];
/** Fields are multiples of the ground mesh's largest cell (FIELD_GRID_M in src/world/scenery-spec.ts), metres. */
export const FIELD_GRID_M = 128;
/** Spacing of the derived river levels along the route, metres. */
export const RIVER_STATION_M = 60;
/** Water never comes closer than this below the road surface, metres. */
export const ROAD_CLEARANCE_M = 8;
/** A valley shallower than this below the road holds no drawn river, metres. */
const MIN_DIP_M = 10;
/** The level rises at most this far above the deepest ground to reach the river's width. */
const MAX_FILL_M = 14;
/** Gaps shorter than this are bridged by interpolation, metres. */
const BRIDGE_GAP_M = 400;
const REACH_M = 740;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;
const constant = name => name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();

export function generatedPath(specPath) {
  return join('src/world/generated', `${basename(specPath, '.json')}-scenery.ts`);
}

export function loadJson(path) { return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')); }

export function validateScenery(spec, route) {
  const errors = [], fail = m => errors.push(m);
  if (!isObject(spec)) return ['scenery file is not an object'];
  if (spec.schema !== SCHEMA) fail(`schema must be ${SCHEMA}`);
  if (!nonEmpty(spec.routeId) || spec.routeId !== route?.id) fail(`routeId must match the route file (${route?.id})`);
  if (!['modelled', 'checked'].includes(spec.status)) fail('status must be modelled or checked');
  if (!/^\d{4}-\d{2}$/.test(spec.checked ?? '')) fail('checked must be YYYY-MM');
  if (!Array.isArray(spec.licences) || !spec.licences.every(nonEmpty)) fail('licences must list the sources');
  if (!nonEmpty(spec.world)) fail('world must name the streamed world folder');
  if (!(spec.blendM >= 0 && spec.blendM <= 20000)) fail('blendM must be 0 to 20000 m');
  const length = Array.isArray(route?.points) ? route.points.at(-1).chainage : 0;
  const materials = isObject(spec.materials) ? spec.materials : {};
  if (!Object.keys(materials).length) fail('materials must define at least one material');
  for (const [key, m] of Object.entries(materials)) {
    if (!isObject(m)) { fail(`materials.${key} is not an object`); continue; }
    if (!nonEmpty(m.label)) fail(`materials.${key}.label is required`);
    if (!GROUND_TEXTURES.includes(m.texture)) fail(`materials.${key}.texture must be one of ${GROUND_TEXTURES.join(', ')}`);
    if (!(m.repeatM >= .5 && m.repeatM <= 50)) fail(`materials.${key}.repeatM must be 0.5 to 50 m`);
    if (!(Array.isArray(m.tint) && m.tint.length === 3 && m.tint.every(t => Number.isFinite(t) && t > 0 && t <= 3))) fail(`materials.${key}.tint must be three linear factors in (0, 3]`);
  }
  const zones = isObject(spec.zones) ? spec.zones : {};
  const material = (label, key, optional = false) => { if (key === undefined && optional) return; if (!(key in materials)) fail(`${label} names unknown material ${key}`); };
  for (const [key, z] of Object.entries(zones)) {
    const label = `zones.${key}`;
    if (!isObject(z)) { fail(`${label} is not an object`); continue; }
    if (!nonEmpty(z.label)) fail(`${label}.label is required`);
    material(`${label}.base`, z.base); material(`${label}.rock`, z.rock); material(`${label}.northFacing`, z.northFacing, true); material(`${label}.talus`, z.talus, true);
    if (!(z.rockSlopeDeg >= 20 && z.rockSlopeDeg <= 70)) fail(`${label}.rockSlopeDeg must be 20 to 70 degrees`);
    if (z.talus !== undefined && !(z.talusSlopeDeg >= 15 && z.talusSlopeDeg < z.rockSlopeDeg)) fail(`${label}.talusSlopeDeg must be 15 degrees up to rockSlopeDeg`);
    if (z.northFacing !== undefined && !(z.northFacingMinSlopeDeg >= 0 && z.northFacingMinSlopeDeg < z.rockSlopeDeg)) fail(`${label}.northFacingMinSlopeDeg must be 0 up to rockSlopeDeg`);
    material(`${label}.alpine`, z.alpine, true); material(`${label}.snow`, z.snow, true);
    if ((z.alpine === undefined) !== (z.alpineAboveM === undefined) || (z.alpineAboveM !== undefined && !(z.alpineAboveM >= 500 && z.alpineAboveM <= 4500))) fail(`${label}: alpine and alpineAboveM (500-4500 m) go together`);
    if ((z.snow === undefined) !== (z.snowAboveM === undefined) || (z.snowAboveM !== undefined && !(z.snowAboveM >= 500 && z.snowAboveM <= 5000))) fail(`${label}: snow and snowAboveM (500-5000 m) go together`);
    if (z.patches !== undefined) {
      const p = isObject(z.patches) ? z.patches : {}, size = Array.isArray(p.sizeM) && p.sizeM.length === 2 ? p.sizeM : [];
      if (!['fields', 'wild'].includes(p.kind)) fail(`${label}.patches.kind must be fields or wild`);
      if (size.length !== 2 || !size.every(s => s >= 40 && s <= 2048)) fail(`${label}.patches.sizeM must be two sizes of 40 to 2048 m`);
      else if (p.kind === 'fields' && !size.every(s => s % FIELD_GRID_M === 0)) fail(`${label}.patches.sizeM must be multiples of ${FIELD_GRID_M} m (the ground mesh's largest cell)`);
      if (!(p.beyondM >= 10 && p.beyondM <= 200)) fail(`${label}.patches.beyondM must be 10 to 200 m`);
      if (!isObject(p.materials) || !Object.keys(p.materials).length) fail(`${label}.patches.materials must weight at least one material`);
      else for (const [name, weight] of Object.entries(p.materials)) { material(`${label}.patches`, name); if (!(Number.isFinite(weight) && weight > 0)) fail(`${label}.patches.materials.${name} must be a positive weight`); }
    }
    if (z.verge !== undefined) { material(`${label}.verge`, z.verge?.material); if (!(z.verge?.reachM > 0 && z.verge.reachM <= 60)) fail(`${label}.verge.reachM must be up to 60 m`); }
    if (z.snowMaxSlopeDeg !== undefined && !(z.snowMaxSlopeDeg >= 15 && z.snowMaxSlopeDeg <= 70)) fail(`${label}.snowMaxSlopeDeg must be 15 to 70 degrees`);
  }
  if (!Array.isArray(spec.stretches) || !spec.stretches.length) fail('stretches must list at least one stretch');
  else spec.stretches.forEach((s, i) => {
    const label = `stretches[${i}]`;
    if (!(Number.isFinite(s.fromM) && Number.isFinite(s.toM) && s.toM > s.fromM)) fail(`${label}: fromM < toM required`);
    if (i === 0 && s.fromM !== 0) fail(`${label} must start at 0`);
    if (i > 0 && s.fromM !== spec.stretches[i - 1].toM) fail(`${label} must start where the previous stretch ends`);
    if (!(s.zone in zones)) fail(`${label} names unknown zone ${s.zone}`);
    if (!nonEmpty(s.place) || !nonEmpty(s.evidence)) fail(`${label} needs place and evidence`);
  });
  if (length && spec.stretches?.length && spec.stretches.at(-1).toM < length) fail(`stretches must reach the route end (${length.toFixed(1)} m)`);
  const cuts = spec.roadCuts;
  if (!isObject(cuts) || !(cuts.reachM > 0 && cuts.reachM <= 200) || !(cuts.minHeightAboveRoadM >= 0) || !(cuts.minSlopeDeg >= 15 && cuts.minSlopeDeg <= 70)) fail('roadCuts needs reachM (0-200), minHeightAboveRoadM and minSlopeDeg (15-70)');
  if (spec.underPlanting !== undefined) {
    const under = isObject(spec.underPlanting) ? spec.underPlanting : {};
    if (!(under.reachM >= 40 && under.reachM <= 400)) fail('underPlanting.reachM must be 40 to 400 m');
    if (!isObject(under.zones)) fail('underPlanting.zones must name a zone per planting profile');
    else for (const [profile, zone] of Object.entries(under.zones)) if (!(zone in zones)) fail(`underPlanting.zones.${profile} names unknown zone ${zone}`);
  }
  if (!Array.isArray(spec.rivers)) fail('rivers must be a list');
  else spec.rivers.forEach((r, i) => {
    const label = `rivers[${i}]`;
    if (!nonEmpty(r.name) || !nonEmpty(r.evidence)) fail(`${label} needs name and evidence`);
    if (!['silty', 'clear'].includes(r.tone)) fail(`${label}.tone must be silty or clear`);
    if (![-1, 0, 1].includes(r.side)) fail(`${label}.side must be -1, 0 or 1`);
    if (!(Number.isFinite(r.fromM) && Number.isFinite(r.toM) && r.fromM >= 0 && r.toM <= length + 1 && r.toM > r.fromM)) fail(`${label}: fromM/toM must lie on the route`);
    if (i > 0 && r.fromM < spec.rivers[i - 1].toM) fail(`${label} overlaps the previous run`);
    if (!(r.halfWidthM >= 5 && r.halfWidthM <= 400)) fail(`${label}.halfWidthM must be 5 to 400 m`);
    if (r.side === 0 && Array.isArray(route?.points) && !route.points.some(p => p.structure === 'bridge' && p.chainage >= r.fromM && p.chainage <= r.toM)) fail(`${label} (side 0) is not at a bridge of the route`);
  });
  return errors;
}

// ---- River levels from the streamed terrain -------------------------------------------
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);
function ecefHeight([x, y, z]) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2)), h = 0;
  for (let i = 0; i < 8; i++) { const s = Math.sin(lat), n = A / Math.sqrt(1 - E2 * s * s); h = p / Math.cos(lat) - n; lat = Math.atan2(z, p * (1 - E2 * n / (n + h))); }
  return h;
}

/** Every terrain vertex of the streamed world as [chainage, lateral, ellipsoidal height, road height]. */
export function terrainBeside(spec) {
  const route = loadJson(spec.routeFile), frame = new LocalFrame(route.origin);
  // Heights are WGS84 ellipsoidal throughout: the local frame's y tilts and falls away with
  // distance from its origin (about 0.8 km at 100 km), so it is no height to compare levels by.
  const points = route.points.map(p => { const [x, , z] = frame.toLocal(p.lon, p.lat, p.height); return { c: p.chainage, x, y: p.height, z, w: p.width }; });
  const manifestPath = join(spec.world, 'stream-pilot', 'manifest.json'), manifestBytes = readFileSync(resolve(ROOT, manifestPath));
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const out = [];
  for (const tile of manifest.tiles) {
    const data = JSON.parse(gunzipSync(readFileSync(resolve(ROOT, spec.world, tile.path.replace(/^world\//, '')))).toString('utf8'));
    const terrain = data.pilotSurfaces.find(s => s.kind === 'terrain'), tileFrame = new LocalFrame(data.pilotMeshOrigin);
    let lo = points.findIndex(p => p.c >= tile.startChainage - 900); if (lo < 1) lo = 1;
    let hi = points.findIndex(p => p.c > tile.endChainage + 900); if (hi < 0) hi = points.length;
    for (let i = 0; i < terrain.positions.length; i += 3) {
      const ecef = tileFrame.toEcef([terrain.positions[i], terrain.positions[i + 1], terrain.positions[i + 2]]), [x, , z] = frame.fromEcef(ecef), y = ecefHeight(ecef);
      let best = Infinity, chainage = 0, lateral = 0, roadY = 0;
      for (let k = lo; k < hi; k++) {
        const a = points[k - 1], b = points[k], dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (!d2) continue;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / d2)), qx = a.x + dx * t, qz = a.z + dz * t, d = Math.hypot(x - qx, z - qz);
        if (d < best) { best = d; chainage = a.c + (b.c - a.c) * t; lateral = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(d2); roadY = a.y + (b.y - a.y) * t; }
      }
      out.push([chainage, lateral, y, roadY]);
    }
  }
  return { rows: out, frame, points, manifestSha: createHash('sha256').update(manifestBytes).digest('hex') };
}

/** Level at which the cross-section (sorted by distance from the road) holds `width` of water around its deepest point. */
export function fillLevel(section, width) {
  let m = 0;
  for (let i = 1; i < section.length; i++) if (section[i][1] < section[m][1]) m = i;
  const floor = section[m][1];
  const extent = level => {
    let left = section[m][0], right = section[m][0];
    for (let i = m; i > 0; i--) { const [d0, h0] = section[i], [d1, h1] = section[i - 1]; if (h1 >= level) { left = d0 + (d1 - d0) * (level - h0) / (h1 - h0); break; } left = d1; }
    for (let i = m; i < section.length - 1; i++) { const [d0, h0] = section[i], [d1, h1] = section[i + 1]; if (h1 >= level) { right = d0 + (d1 - d0) * (level - h0) / (h1 - h0); break; } right = d1; }
    return Math.abs(right - left);
  };
  for (let rise = .5; rise <= MAX_FILL_M; rise += .25) if (extent(floor + rise) >= width) return { level: floor + rise, floor, channel: section[m][0], edge: m === section.length - 1 };
  return { level: floor + MAX_FILL_M, floor, channel: section[m][0], edge: m === section.length - 1 };
}

export function deriveRiverLevels(spec, beside = terrainBeside(spec)) {
  const { rows, points } = beside;
  const roadAt = c => { let lo = 0, hi = points.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].c <= c) lo = mid; else hi = mid; } const a = points[lo], b = points[hi], t = Math.max(0, Math.min(1, (c - a.c) / Math.max(1e-6, b.c - a.c))); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, w: a.w + (b.w - a.w) * t }; };
  const bins = new Map();
  for (const row of rows) { const k = Math.floor(row[0] / RIVER_STATION_M); let b = bins.get(k); if (!b) bins.set(k, b = []); b.push(row); }
  // One level per station along the whole leg, for every run, then made monotonic in chainage.
  const stations = [];
  for (const run of spec.rivers) {
    for (let c = Math.ceil(run.fromM / RIVER_STATION_M) * RIVER_STATION_M; c <= run.toM; c += RIVER_STATION_M) {
      const near = [...(bins.get(Math.floor(c / RIVER_STATION_M) - 1) ?? []), ...(bins.get(Math.floor(c / RIVER_STATION_M)) ?? [])].filter(r => Math.abs(r[0] - c) <= RIVER_STATION_M);
      const road = roadAt(c), inner = road.w / 2 + 12;
      const sides = run.side === 0 ? [-1, 1] : [run.side];
      let found = null;
      for (const side of sides) {
        const section = near.filter(r => r[1] * side >= inner && Math.abs(r[1]) <= REACH_M).map(r => [Math.abs(r[1]), r[2]]).sort((a, b) => a[0] - b[0]);
        if (section.length < 4) continue;
        const fill = fillLevel(section, 2 * run.halfWidthM);
        if (fill.edge || road.y - fill.floor < MIN_DIP_M) continue;
        if (!found || fill.floor < found.floor) found = { ...fill, channel: fill.channel * side };
      }
      if (run.side === 0) {
        // Under the bridge: the deepest ground anywhere across the valley.
        const section = near.filter(r => Math.abs(r[1]) <= REACH_M).map(r => [r[1], r[2]]).sort((a, b) => a[0] - b[0]);
        if (section.length >= 4) { const fill = fillLevel(section, 2 * run.halfWidthM); if (road.y - fill.floor >= MIN_DIP_M) found = fill; }
      }
      const level = found ? Math.min(found.level, road.y - ROAD_CLEARANCE_M) : null;
      const drawn = level !== null && level >= found.floor + .3;
      stations.push({ run, c, road, level: drawn ? level : null, floor: drawn ? found.floor : null, channel: drawn ? Math.round(found.channel) : null });
    }
  }
  // Water never rises downstream (lower chainage). Each level is the lowest fill found at or
  // upstream of its station, after a running median over five stations: so the valley never
  // holds more water than the river's width anywhere, at the cost of a narrower river below
  // deep pools (pooling the levels instead flooded the canyon floor far wider than the river).
  const known = stations.filter(s => s.level !== null);
  const median = known.map((_, i) => { const w = known.slice(Math.max(0, i - 2), i + 3).map(s => s.level).sort((a, b) => a - b); return w[w.length >> 1]; });
  let lowest = Infinity;
  for (let i = known.length - 1; i >= 0; i--) { lowest = Math.min(lowest, median[i]); known[i].level = lowest; }
  for (let i = known.length - 1; i >= 0; i--) if (known[i].level < known[i].floor + .3) known[i].visible = false;
  if (process.env.TCR_SCENERY_DEBUG) console.log(`water above the local valley floor at ${known.filter(s => s.visible !== false).length} of ${known.length} stations`);
  // Short gaps are bridged; long gaps (river out of reach) stay empty.
  for (let i = 0; i < stations.length; i++) {
    if (stations[i].level !== null) continue;
    let j = i; while (j < stations.length && stations[j].level === null) j++;
    const before = stations[i - 1], after = stations[j];
    if (before && after && before.run === after.run && after.c - before.c <= BRIDGE_GAP_M) for (let k = i; k < j; k++) { const t = (stations[k].c - before.c) / (after.c - before.c); stations[k].level = before.level + (after.level - before.level) * t; stations[k].channel = Math.round(before.channel + (after.channel - before.channel) * t); }
    i = j;
  }
  return spec.rivers.map(run => ({
    name: run.name, side: run.side,
    stations: stations.filter(s => s.run === run).map(s => {
      if (s.level === null) return [s.c, null, null];
      return [s.c, Math.round(s.level * 100) / 100, s.channel];
    }),
  }));
}

/**
 * The scenery as the game reads it (ScenerySpec) without its river levels, keys in a fixed
 * order: the body of the generated module, and the `scenery` part of a section's companion
 * file (scripts/section-companions.mjs).
 */
export function sceneryBody(spec, manifestSha) {
  return {
    routeId: spec.routeId, status: spec.status, checked: spec.checked, licences: spec.licences, blendM: spec.blendM,
    materials: spec.materials, zones: spec.zones,
    stretches: spec.stretches.map(s => ({ fromM: s.fromM, toM: s.toM, zone: s.zone, place: s.place, evidence: s.evidence })),
    roadCuts: spec.roadCuts,
    ...(spec.underPlanting ? { underPlanting: spec.underPlanting } : {}),
    rivers: spec.rivers.map(r => ({ name: r.name, tone: r.tone, fromM: r.fromM, toM: r.toM, side: r.side, halfWidthM: r.halfWidthM, evidence: r.evidence })),
    riverStationM: RIVER_STATION_M,
    derivedFrom: manifestSha,
  };
}

export function renderModule(spec, specPath, levels, manifestSha) {
  const name = `${constant(basename(specPath, '.json'))}_SCENERY`;
  const json = JSON.stringify(sceneryBody(spec, manifestSha), null, 2);
  const levelText = levels.map(l => `  { name: ${JSON.stringify(l.name)}, side: ${l.side}, stations: [\n${l.stations.map(s => `    [${s.map(v => v === null ? "null" : v).join(', ')}],`).join('\n')}\n  ] },`).join('\n');
  return [
    `// Generated by scripts/canyon-scenery.mjs from ${specPath.replaceAll('\\', '/')}. Do not edit;`,
    '// change the JSON file and run `npm run scenery:build`. River levels are derived from the',
    '// streamed terrain named by derivedFrom (SHA-256 of its stream-pilot manifest).',
    "import type { RiverLevels, ScenerySpec } from '../scenery-spec';",
    '',
    `const RIVER_LEVELS: readonly RiverLevels[] = [\n${levelText}\n];`,
    '',
    `export const ${name}: ScenerySpec = { ...${json.replace(/\n/g, '\n')}, riverLevels: RIVER_LEVELS };`,
    '',
  ].join('\n');
}

/** The header part of the generated module (everything but the derived levels), for the light check. */
function specPart(text) { return text.slice(text.indexOf('export const ')); }

/** SHA-256 of the streaming manifest of the world a scenery file belongs to. */
export function manifestSha(spec) { return createHash('sha256').update(readFileSync(resolve(ROOT, spec.world, 'stream-pilot', 'manifest.json'))).digest('hex'); }

/** A scenery file that is complete in itself; the sections beyond Banff extend a shared one and have no module. */
function ownSpec(specPath) {
  const spec = loadJson(specPath);
  if (spec.base !== undefined) throw new Error(`${specPath} belongs to a section beyond Banff; run npm run companions:build (or companions:check) -- <section id>`);
  return spec;
}
/** True when the generated module matches its JSON file and the world it was derived from. Used by the tests. */
export function sceneryIsCurrent(specPath = DEFAULT_SPEC) {
  const spec = ownSpec(specPath), errors = validateScenery(spec, loadJson(spec.routeFile));
  if (errors.length) return { ok: false, errors };
  let current = '';
  try { current = readFileSync(resolve(ROOT, generatedPath(specPath)), 'utf8'); } catch { return { ok: false, errors: [`${generatedPath(specPath)} is missing`] }; }
  const expected = renderModule(spec, specPath, [], manifestSha(spec));
  return specPart(current) === specPart(expected) && current.includes('const RIVER_LEVELS') ? { ok: true, errors: [] } : { ok: false, errors: [`${generatedPath(specPath)} is out of date; run npm run scenery:build`] };
}

function build(specPath) {
  const spec = ownSpec(specPath), errors = validateScenery(spec, loadJson(spec.routeFile));
  if (errors.length) throw new Error(`${specPath} is not valid:\n- ${errors.join('\n- ')}`);
  const beside = terrainBeside(spec), levels = deriveRiverLevels(spec, beside), out = generatedPath(specPath);
  mkdirSync(dirname(resolve(ROOT, out)), { recursive: true });
  writeFileSync(resolve(ROOT, out), renderModule(spec, specPath, levels, beside.manifestSha));
  for (const l of levels) { const drawn = l.stations.filter(s => s[1] !== null).length; console.log(`${l.name} (side ${l.side}): water at ${drawn} of ${l.stations.length} stations`); }
  console.log(`wrote ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2), specPath = args.find(a => !a.startsWith('--')) ?? DEFAULT_SPEC;
  try {
    if (command === 'build') build(specPath);
    else if (command === 'check') { const r = sceneryIsCurrent(specPath); if (!r.ok) throw new Error(r.errors.join('\n')); console.log(`${generatedPath(specPath)} matches ${specPath}`); }
    else { console.error('usage: canyon-scenery.mjs build|check [scenery.json]'); process.exitCode = 2; }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

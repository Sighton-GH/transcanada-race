#!/usr/bin/env node
/**
 * Fuel and charging stop generator.
 *
 *   node scripts/fuel-stations.mjs build [tools/fuel/hope-highway-1-stations.json]
 *   node scripts/fuel-stations.mjs check [tools/fuel/hope-highway-1-stations.json]
 *
 * `build` validates a station file against its packaged route and writes
 * src/world/generated/<name>.ts; `check` fails when the file is invalid or the module is
 * stale (the test suite runs it). A station gives either `chainageM` or the `lat`/`lon` of
 * the real station, which is projected onto the route (it must lie within 3 km). The
 * validator refuses stops on bridges or in tunnels, stops closer than 2 km, and any stretch
 * (including the start and the end of the route) longer than `maxGapM` without a stop, so
 * a long empty section such as a mountain pass must get a station before it can be built.
 * See docs/CORRIDOR-TOOLS.md.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadJson, ROOT, routeProjector } from './corridor-sections.mjs';

export const DEFAULT_STATIONS = 'tools/fuel/hope-highway-1-stations.json';
export const STATION_SCHEMA = 'tcr-fuel-stations/1';
export const MIN_SPACING_M = 2000;
export const MAX_PROJECTION_M = 3000;
const SERVICES = ['fuel', 'electric'];
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const constant = name => name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();

export function generatedStationsPath(specPath) { return join('src/world/generated', `${basename(specPath, '.json')}.ts`); }

/**
 * Chainage of each station (given or projected) and every problem with the file. The sections
 * beyond Banff (scripts/section-companions.mjs) ask for more room: `joinClearanceM` from both
 * ends of the package, and `structureClearanceM` = [before, after] a bridge or tunnel.
 */
export function resolveStations(spec, route, { joinClearanceM = 50, structureClearanceM = [60, 60] } = {}) {
  const errors = [], fail = message => errors.push(message), placed = [];
  if (!isObject(spec)) return { errors: ['Station file is not an object'], stations: [] };
  if (spec.schema !== STATION_SCHEMA) fail(`schema must be ${STATION_SCHEMA}`);
  if (!route || route.id !== spec.routeId) fail(`routeId ${spec.routeId} does not match the route file (${route?.id})`);
  const points = route?.points ?? [], length = points.at(-1)?.chainage ?? 0;
  if (!/^\d{4}-\d{2}$/.test(spec.checked ?? '')) fail('checked must be YYYY-MM');
  if (!Array.isArray(spec.licences) || !spec.licences.length || spec.licences.some(l => typeof l !== 'string' || !l.trim())) fail('licences must list the data sources');
  if (typeof spec.note !== 'string' || !spec.note.trim()) fail('note is required');
  if (!(spec.maxGapM >= 5000 && spec.maxGapM <= 300000)) fail('maxGapM must be between 5 and 300 km');
  const project = points.length > 1 ? routeProjector(route) : () => null;
  const [before, after] = structureClearanceM;
  const structureNear = chainage => points.some(p => p.chainage >= chainage - before && p.chainage <= chainage + after && (p.structure === 'bridge' || p.structure === 'tunnel'));
  const ids = new Set();
  for (const [i, station] of (Array.isArray(spec.stations) ? spec.stations : (fail('stations must be a list'), [])).entries()) {
    const label = `stations[${i}]`;
    if (!isObject(station)) { fail(`${label} is not an object`); continue; }
    if (typeof station.id !== 'string' || !/^[a-z0-9-]{3,60}$/.test(station.id) || ids.has(station.id)) fail(`${label}.id must be a unique lower-case slug`);
    ids.add(station.id);
    let chainage = station.chainageM;
    if (chainage === undefined && Number.isFinite(station.lat) && Number.isFinite(station.lon)) {
      const hit = project({ lat: station.lat, lon: station.lon });
      if (!hit || hit.distance > MAX_PROJECTION_M) fail(`${label} lies more than ${MAX_PROJECTION_M} m from the route`);
      else chainage = Math.round(hit.chainage);
    }
    if (!Number.isFinite(chainage) || chainage < joinClearanceM || chainage > length - joinClearanceM) { fail(`${label}: chainageM (or lat/lon) must place it inside ${joinClearanceM}..${(length - joinClearanceM).toFixed(0)} m`); continue; }
    if (structureNear(chainage)) fail(`${label} is within ${Math.max(before, after)} m of a bridge or tunnel; move it to open ground`);
    for (const key of ['place', 'evidence']) if (typeof station[key] !== 'string' || !station[key].trim()) fail(`${label}.${key} is required`);
    // An at-grade stop in a community (beyond Hope) has no exit number: give an empty string.
    if (typeof station.exit !== 'string') fail(`${label}.exit is required (an empty string where there is no exit)`);
    if (!Array.isArray(station.services) || !station.services.length || station.services.some(s => !SERVICES.includes(s))) fail(`${label}.services must list fuel and/or electric`);
    if (!['modelled', 'checked'].includes(station.status)) fail(`${label}.status must be modelled or checked`);
    placed.push({ ...station, chainageM: chainage });
  }
  for (let i = 1; i < placed.length; i++) {
    if (placed[i].chainageM - placed[i - 1].chainageM < MIN_SPACING_M) fail(`stations ${placed[i - 1].id} and ${placed[i].id} are out of order or closer than ${MIN_SPACING_M} m`);
  }
  const stops = [0, ...placed.map(s => s.chainageM), length];
  for (let i = 1; i < stops.length; i++) {
    if (stops[i] - stops[i - 1] > spec.maxGapM) fail(`no station between ${(stops[i - 1] / 1000).toFixed(1)} and ${(stops[i] / 1000).toFixed(1)} km (more than maxGapM)`);
  }
  return { errors, stations: placed };
}

export function renderStationsModule(spec, stations, specPath) {
  const name = `${constant(basename(specPath, '.json'))}`;
  const body = {
    routeId: spec.routeId, checked: spec.checked, maxGapM: spec.maxGapM, note: spec.note, licences: spec.licences,
    stations: stations.map(s => ({ id: s.id, chainageM: s.chainageM, exit: s.exit, place: s.place, services: s.services, status: s.status, evidence: s.evidence })),
  };
  return [
    `// Generated by scripts/fuel-stations.mjs from ${specPath.replaceAll('\\', '/')}. Do not edit;`,
    '// change the JSON file and run `npm run stations:build`.',
    "import type { FuelStationSpec } from '../fuel-stations';",
    '',
    `export const ${name}: FuelStationSpec = ${JSON.stringify(body, null, 2)};`,
    '',
  ].join('\n');
}

/** True when the generated module matches its station file. Used by the tests. */
export function stationsAreCurrent(specPath = DEFAULT_STATIONS) {
  const spec = loadJson(specPath), { errors, stations } = resolveStations(spec, loadJson(spec.routeFile));
  if (errors.length) return { ok: false, errors };
  let current = '';
  try { current = readFileSync(resolve(ROOT, generatedStationsPath(specPath)), 'utf8'); } catch { /* missing */ }
  return current === renderStationsModule(spec, stations, specPath) ? { ok: true, errors: [] } : { ok: false, errors: [`${generatedStationsPath(specPath)} is out of date`] };
}

function build(specPath, write) {
  const spec = loadJson(specPath);
  if (spec.routeFile === undefined) throw new Error(`${specPath} belongs to a section beyond Banff; run npm run companions:build (or companions:check) -- <section id>`);
  const { errors, stations } = resolveStations(spec, loadJson(spec.routeFile));
  if (errors.length) throw new Error(`${specPath} is not valid:\n- ${errors.join('\n- ')}`);
  const out = generatedStationsPath(specPath), text = renderStationsModule(spec, stations, specPath);
  let current = null;
  try { current = readFileSync(resolve(ROOT, out), 'utf8'); } catch { /* not generated yet */ }
  if (write) {
    mkdirSync(dirname(resolve(ROOT, out)), { recursive: true });
    if (current !== text) writeFileSync(resolve(ROOT, out), text);
    console.log(`${current === text ? 'unchanged' : 'wrote'} ${out} (${stations.length} stations)`);
  } else if (current !== text) throw new Error(`${out} is out of date with ${specPath}; run npm run stations:build`);
  else console.log(`${out} matches ${specPath}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') build(args.find(a => !a.startsWith('--')) ?? DEFAULT_STATIONS, command === 'build');
    else { console.error('usage: fuel-stations.mjs build|check [stations.json]'); process.exitCode = 2; }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

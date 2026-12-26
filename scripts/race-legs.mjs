#!/usr/bin/env node
/**
 * Race stage (leg) list generator.
 *
 *   node scripts/race-legs.mjs build [tools/legs/highway-1-legs.json]
 *   node scripts/race-legs.mjs check [tools/legs/highway-1-legs.json]
 *
 * `build` validates the leg list against each leg's packaged world and the corridor survey,
 * places every checkpoint and finish on its leg (a survey junction or fuel community by its
 * survey chainage, a community by its coordinates, both projected onto the leg by position)
 * and writes src/race/generated/<name>.ts. `check` fails when the file is invalid or the
 * module is stale (the test suite runs it). The legs are the sections of one race stage, joined
 * in road order (src/world/race-world.ts). A later section (Salmon Arm, Revelstoke, Golden, Banff,
 * Calgary) plugs in by adding its world package and an entry at the end, named as `next` by the
 * leg before it. See docs/RACE-ROUTE.md and docs/CORRIDOR-TOOLS.md.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadJson, ROOT, routeForSpec, routeProjector } from './corridor-sections.mjs';

export const DEFAULT_LEGS = 'tools/legs/highway-1-legs.json';
export const LEGS_SCHEMA = 'tcr-race-legs/1';
/** A survey item is a point on the road; a community centre may sit off the highway. */
export const MAX_SURVEY_OFFSET_M = 300;
export const MAX_COMMUNITY_OFFSET_M = 3000;
/** Checkpoints keep clear of the start grid and of the finish. */
export const MIN_START_CLEARANCE_M = 1000;
export const MIN_FINISH_CLEARANCE_M = 1000;
/** A line finish needs paved run-out to stop beyond it (the Hope finish uses 90 m). */
export const MIN_RUNOUT_M = 150;
/** Start grid of a later leg: in from the start of its road mesh by more than half a car. */
export const MIN_LATER_GRID_M = 8;
export const MAX_GRID_M = 50;
/** Farthest a road point may lie from the shared frame origin of the joined race route. */
export const MAX_FRAME_REACH_M = 320_000;
/** ... west of this longitude, where the shared frame is one rigid tangent frame. */
export const RIGID_FRAME_LIMIT_LON = -115.45;
/** A section starts beside the road of the one before it, at most this far to the side: its first metres are
 * bent onto that road (src/world/route-sections.ts) ... */
export const MAX_JOIN_ASIDE_M = 10;
/** ... and along the road within the step the game accepts at a join, which no bend takes out: the same number
 * as MAX_SECTION_JOIN_STEP_M in src/world/route.ts. */
export const MAX_JOIN_STEP_M = 8;
/** The game refuses a section that ends further than this before the next one starts (raceSections, src/race/legs.ts). */
export const MAX_JOIN_GAP_M = .01;
/** ... and within this distance of that road's end (the Hope run-out is 90 m). */
export const MAX_JOIN_RUNOUT_M = 200;
const ROADS = ['divided', 'two-way'];
const HEADINGS = ['north', 'south', 'east', 'west'];
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const constant = name => name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
const slug = value => typeof value === 'string' && /^[a-z0-9-]{2,60}$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
/** Great-circle ground distance, metres (enough to bound the frame's reach). */
function groundDistance(a, b) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function generatedLegsPath(specPath) { return join('src/race/generated', `${basename(specPath, '.json')}.ts`); }

/** The packaged route of a world folder, read through its manifest. */
export function worldRoute(world) {
  const manifest = loadJson(join(world, 'route-manifest.json'));
  return { manifest, route: loadJson(join(world, manifest.route.url.replace(/^\/world\//, ''))) };
}

/** Survey chainage (metres from the end of the Hope route) to a position on the survey line. */
function surveyLocator(survey) {
  const line = routeForSpec(survey), points = line.points;
  return atM => {
    if (!(atM >= 0 && atM <= points.at(-1).chainage)) return null;
    let low = 0, high = points.length - 1;
    while (high - low > 1) { const mid = (low + high) >>> 1; if (points[mid].chainage <= atM) low = mid; else high = mid; }
    const a = points[low], b = points[high], t = (atM - a.chainage) / Math.max(1e-9, b.chainage - a.chainage);
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  };
}

function surveyItem(survey, ref) {
  if (!isObject(ref)) return null;
  if (ref.list === 'junctions') return survey.junctions?.find(j => j.name === ref.name) ?? null;
  if (ref.list === 'fuel') return survey.fuel?.find(f => f.community === ref.community) ?? null;
  if (ref.list === 'passes') return survey.passes?.find(p => p.name === ref.name) ?? null;
  return null;
}

/** Leg chainage of a place or finish, and every problem placing it. */
function placeOn(item, label, ctx) {
  const { survey, locate, fail } = ctx;
  let project = ctx.project;
  let geo, limit;
  if (item.survey !== undefined) {
    const found = surveyItem(survey, item.survey);
    if (!found) { fail(`${label}.survey does not name a ${item.survey?.list ?? '?'} entry in the corridor survey`); return null; }
    geo = locate(found.atM);
    limit = MAX_SURVEY_OFFSET_M;
    if (!geo) { fail(`${label}: survey chainage ${found.atM} is outside the survey frame`); return null; }
  } else if (isObject(item.geo) && Number.isFinite(item.geo.lat) && Number.isFinite(item.geo.lon)) {
    geo = item.geo;
    limit = Math.min(MAX_COMMUNITY_OFFSET_M, Number.isFinite(item.maxOffsetM) ? item.maxOffsetM : MAX_COMMUNITY_OFFSET_M);
    // A community centre may lie across a river from the road: search the whole allowed reach.
    project = ctx.projectFar();
  } else { fail(`${label} needs survey or geo`); return null; }
  const hit = project(geo);
  if (!hit || hit.distance > limit) { fail(`${label} lies more than ${limit} m from the leg (${hit ? Math.round(hit.distance) : '?'} m)`); return null; }
  return { chainageM: Math.round(hit.chainage), offsetM: Math.round(hit.distance) };
}

/**
 * Where a section joins, in the chainage of the section before it: `hitM` is where its first point lies on that
 * road, `nationalM` where the packages' national chainages put it. Where the two agree to within 2 m (a run-out
 * joined at a knot beside the road) the national chainage is kept exactly, so the earlier sections keep theirs;
 * but never past the end of the road before, which the game would refuse as a gap.
 */
export function joinChainage(hitM, nationalM, beforeLengthM) {
  return Math.abs(hitM - nationalM) < 2 && nationalM <= beforeLengthM + MAX_JOIN_GAP_M ? nationalM : hitM;
}

/** Resolved legs (checkpoint and finish chainages) and every problem with the file. */
export function resolveLegs(spec, worlds = leg => worldRoute(leg.world)) {
  const errors = [], fail = message => errors.push(message), legs = [];
  if (!isObject(spec)) return { errors: ['Leg file is not an object'], legs };
  if (spec.schema !== LEGS_SCHEMA) fail(`schema must be ${LEGS_SCHEMA}`);
  if (!/^\d{4}-\d{2}$/.test(spec.checked ?? '')) fail('checked must be YYYY-MM');
  if (!text(spec.note)) fail('note is required');
  if (!Array.isArray(spec.licences) || !spec.licences.length || spec.licences.some(l => !text(l))) fail('licences must list the data sources');
  if (!Array.isArray(spec.legs) || !spec.legs.length) { fail('legs must be a non-empty list'); return { errors, legs }; }
  const origin = spec.frameOrigin;
  if (!isObject(origin) || !(Math.abs(origin.lat) < 85) || !(Math.abs(origin.lon) <= 180) || !Number.isFinite(origin.height) || !text(origin.note)) fail('frameOrigin needs lat, lon, height and a note');
  const survey = loadJson(spec.survey), locate = surveyLocator(survey);
  const ids = new Set(spec.legs.map(leg => leg?.id)), served = new Set();
  let previousJoinM = 0;
  for (const [i, leg] of spec.legs.entries()) {
    const label = `legs[${i}]`;
    if (!isObject(leg)) { fail(`${label} is not an object`); continue; }
    if (!slug(leg.id) || spec.legs.filter(other => other?.id === leg.id).length > 1) fail(`${label}.id must be a unique lower-case slug`);
    for (const key of ['title', 'from', 'to', 'region', 'routeId', 'world']) if (!text(leg[key])) fail(`${label}.${key} is required`);
    if (!ROADS.includes(leg.road)) fail(`${label}.road must be ${ROADS.join(' or ')}`);
    if (!HEADINGS.includes(leg.heading)) fail(`${label}.heading must be ${HEADINGS.join(', ')}`);
    if (!(leg.roadSpeedKmh >= 50 && leg.roadSpeedKmh <= 120)) fail(`${label}.roadSpeedKmh must be 50..120`);
    if (leg.roadChanges !== undefined && !(Array.isArray(leg.roadChanges) && leg.roadChanges.every((change, k) => isObject(change) && text(change.name) && change.fromM > (leg.roadChanges[k - 1]?.fromM ?? 0) && (change.heading === undefined || HEADINGS.includes(change.heading))))) fail(`${label}.roadChanges must name the road from each place on, in road order (heading, if given: ${HEADINGS.join(', ')})`);
    // The road mesh of a leg starts at chainage 0: the grid sits far enough in for a whole car.
    if (!(Number.isFinite(leg.gridM) && leg.gridM >= 0 && leg.gridM <= MAX_GRID_M) || (i > 0 && leg.gridM < MIN_LATER_GRID_M)) fail(`${label}.gridM must be ${i > 0 ? MIN_LATER_GRID_M : 0}..${MAX_GRID_M} m`);
    if (typeof leg.servedAt !== 'string' || !/^\/world\/(legs\/[a-z0-9-]+\/)?$/.test(leg.servedAt) || served.has(leg.servedAt)) fail(`${label}.servedAt must be /world/ or a unique /world/legs/<id>/`);
    served.add(leg.servedAt);
    if (leg.servedAt !== '/world/' && leg.servedAt !== `/world/legs/${leg.id}/`) fail(`${label}.servedAt must be /world/legs/${leg.id}/`);
    if (leg.next !== undefined && (!ids.has(leg.next) || leg.next === leg.id)) fail(`${label}.next must name another leg`);
    if (i > 0 && spec.legs[i - 1]?.next !== leg.id) fail(`${label} must follow from the leg before it (legs[${i - 1}].next)`);
    let world;
    try { world = worlds(leg); } catch (error) { fail(`${label}.world cannot be read: ${error instanceof Error ? error.message : error}`); continue; }
    const route = world.route, length = route.points.at(-1).chainage;
    if (route.id !== leg.routeId || world.manifest.route.id !== leg.routeId) fail(`${label}.routeId ${leg.routeId} does not match its world (${route.id})`);
    if (i > 0 && (route.nationalChainageOffsetMetres ?? 0) <= 0) fail(`${label}: a later leg needs a national chainage offset`);
    if (leg.road === 'two-way' && route.undivided !== true) fail(`${label}: a two-way leg needs an undivided route package`);
    if (isObject(origin) && Number.isFinite(origin.lat) && Number.isFinite(origin.lon)) {
      // The rigid part of the shared frame ends at RIGID_FRAME_LIMIT_LON; east of it the frame is a flat map (src/world/drive-frame.ts).
      const far = Math.max(0, ...route.points.filter(p => p.lon < RIGID_FRAME_LIMIT_LON).map(p => groundDistance(origin, p)));
      if (far > MAX_FRAME_REACH_M) fail(`${label} reaches ${Math.round(far / 1000)} km from frameOrigin (at most ${MAX_FRAME_REACH_M / 1000} km)`);
    }
    // Joined chainage of this leg's chainage zero. Packages give their start as a national
    // chainage, but each package's own length drifts from it (its line is moved to the
    // eastbound carriageway and smoothed), by up to about 20 m per section. So a section joins
    // where its first point lies on the road of the one before it, found by position: the
    // joined route has no gap or overlap there, and stays within metres of national chainage.
    let joinOffsetM = route.nationalChainageOffsetMetres ?? 0;
    if (i > 0) {
      const before = worlds(spec.legs[i - 1]).route, beforeLength = before.points.at(-1).chainage;
      const hit = routeProjector(before)(route.points[0]), aside = hit ? Math.abs(hit.lateral) : Infinity;
      if (!hit || aside > MAX_JOIN_ASIDE_M) fail(`${label} does not start on the road of the leg before it (${hit ? Math.round(aside) + ' m off' : 'not near it'}; at most ${MAX_JOIN_ASIDE_M} m)`);
      else if (beforeLength - hit.chainage > MAX_JOIN_RUNOUT_M) fail(`${label} starts ${Math.round(beforeLength - hit.chainage)} m before the end of the leg before it (at most ${MAX_JOIN_RUNOUT_M} m)`);
      else {
        const national = (route.nationalChainageOffsetMetres ?? 0) - (before.nationalChainageOffsetMetres ?? 0), at = joinChainage(hit.chainage, national, beforeLength);
        joinOffsetM = previousJoinM + at;
        // Past the end of the road the projection stays at the end: the rest of the way is the gap.
        const gap = Math.sqrt(Math.max(0, hit.distance ** 2 - hit.lateral ** 2)), step = Math.abs(hit.chainage - at) + gap;
        if (step > MAX_JOIN_STEP_M) fail(gap > 0 ? `${label}: the leg before it does not reach its start (${gap.toFixed(1)} m short; at most ${MAX_JOIN_STEP_M} m)` : `${label} joins ${step.toFixed(1)} m from its start (at most ${MAX_JOIN_STEP_M} m)`);
      }
      // As raceSections checks it, with the lengths rounded as the module has them.
      const lengthM = Math.round(beforeLength * 1000) / 1000;
      if (!(joinOffsetM > previousJoinM) || joinOffsetM > previousJoinM + lengthM + MAX_JOIN_GAP_M) fail(`${label}: the leg before it does not reach its start (${(joinOffsetM - previousJoinM - lengthM).toFixed(2)} m short)`);
    }
    previousJoinM = joinOffsetM;
    let far = null;
    const project = routeProjector(route), projectFar = () => (far ??= routeProjector(route, MAX_COMMUNITY_OFFSET_M));
    const ctx = { survey, locate, project, projectFar, fail };
    const finish = leg.finish;
    let finishM = null, finishOut = null;
    if (!isObject(finish) || !text(finish.name) || !text(finish.detail)) fail(`${label}.finish needs a name and detail`);
    else if (finish.kind === 'hope-water-avenue') {
      if (leg.routeId !== 'nrn-bc-hope-offline-v1') fail(`${label}.finish hope-water-avenue is only for the Hope route`);
      finishOut = { kind: finish.kind, name: finish.name, detail: finish.detail };
    } else if (finish.kind === 'line') {
      if (!['checked', 'modelled'].includes(finish.status) || !text(finish.evidence)) fail(`${label}.finish needs status and evidence`);
      const at = placeOn(finish, `${label}.finish`, ctx);
      if (at) {
        finishM = at.chainageM;
        if (length - finishM < MIN_RUNOUT_M) fail(`${label}.finish leaves ${Math.round(length - finishM)} m of run-out (needs ${MIN_RUNOUT_M})`);
        finishOut = { kind: finish.kind, name: finish.name, detail: finish.detail, chainageM: finishM, status: finish.status, evidence: finish.evidence };
      }
    } else fail(`${label}.finish.kind must be line or hope-water-avenue`);
    const places = [];
    for (const [k, place] of (Array.isArray(leg.places) ? leg.places : (fail(`${label}.places must be a list`), [])).entries()) {
      const pl = `${label}.places[${k}]`;
      if (!isObject(place) || !slug(place.id) || !text(place.name) || !text(place.area) || !text(place.evidence) || !['checked', 'modelled'].includes(place.status)) { fail(`${pl} needs id, name, area, status and evidence`); continue; }
      const at = placeOn(place, pl, ctx);
      if (!at) continue;
      if (at.chainageM < MIN_START_CLEARANCE_M) fail(`${pl} is within ${MIN_START_CLEARANCE_M} m of the start`);
      if (finishM !== null && at.chainageM > finishM - MIN_FINISH_CLEARANCE_M) fail(`${pl} is within ${MIN_FINISH_CLEARANCE_M} m of the finish or beyond it`);
      if (places.length && at.chainageM <= places.at(-1).chainageM) fail(`${pl} is not in road order`);
      places.push({ id: place.id, name: place.name, area: place.area, chainageM: at.chainageM, offsetM: at.offsetM, status: place.status, evidence: place.evidence });
    }
    legs.push({
      id: leg.id, title: leg.title, routeId: leg.routeId, servedAt: leg.servedAt, from: leg.from, to: leg.to, region: leg.region,
      ...(leg.chapter ? { chapter: leg.chapter } : {}), heading: leg.heading, road: leg.road, roadSpeedKmh: leg.roadSpeedKmh, ...(leg.roadName ? { roadName: leg.roadName } : {}), ...(leg.roadChanges ? { roadChanges: leg.roadChanges.map(({ fromM, name, heading }) => ({ fromM, name, ...(heading ? { heading } : {}) })) } : {}), gridM: leg.gridM,
      lengthM: Math.round(length * 1000) / 1000, nationalChainageOffsetM: route.nationalChainageOffsetMetres ?? 0, joinOffsetM,
      places, finish: finishOut, ...(leg.next ? { next: leg.next } : {}),
    });
  }
  return { errors, legs };
}

export function renderLegsModule(spec, legs, specPath) {
  const { lat, lon, height } = spec.frameOrigin;
  const body = { checked: spec.checked, note: spec.note, licences: spec.licences, frameOrigin: { lat, lon, height }, legs };
  return [
    `// Generated by scripts/race-legs.mjs from ${specPath.replaceAll('\\', '/')}. Do not edit;`,
    '// change the JSON file and run `npm run legs:build`.',
    "import type { RaceLegList } from '../legs';",
    '',
    `export const ${constant(basename(specPath, '.json'))}: RaceLegList = ${JSON.stringify(body, null, 2)};`,
    '',
  ].join('\n');
}

/** True when the generated module matches its leg file. Used by the tests. */
export function legsAreCurrent(specPath = DEFAULT_LEGS) {
  const spec = loadJson(specPath), { errors, legs } = resolveLegs(spec);
  if (errors.length) return { ok: false, errors };
  let current = '';
  try { current = readFileSync(resolve(ROOT, generatedLegsPath(specPath)), 'utf8'); } catch { /* missing */ }
  return current === renderLegsModule(spec, legs, specPath) ? { ok: true, errors: [] } : { ok: false, errors: [`${generatedLegsPath(specPath)} is out of date`] };
}

function build(specPath, write) {
  const spec = loadJson(specPath), { errors, legs } = resolveLegs(spec);
  if (errors.length) throw new Error(`${specPath} is not valid:\n- ${errors.join('\n- ')}`);
  const out = generatedLegsPath(specPath), body = renderLegsModule(spec, legs, specPath);
  let current = null;
  try { current = readFileSync(resolve(ROOT, out), 'utf8'); } catch { /* not generated yet */ }
  if (write) {
    mkdirSync(dirname(resolve(ROOT, out)), { recursive: true });
    if (current !== body) writeFileSync(resolve(ROOT, out), body);
    console.log(`${current === body ? 'unchanged' : 'wrote'} ${out} (${legs.length} legs)`);
    for (const leg of legs) console.log(`  ${leg.id}: ${leg.places.map(p => `${p.name} ${(p.chainageM / 1000).toFixed(2)} km (${p.offsetM} m off)`).join(', ') || 'no checkpoints'}; finish ${leg.finish?.name}${leg.finish?.chainageM ? ' ' + (leg.finish.chainageM / 1000).toFixed(2) + ' km' : ''}`);
  } else if (current !== body) throw new Error(`${out} is out of date with ${specPath}; run npm run legs:build`);
  else console.log(`${out} matches ${specPath}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') build(args.find(a => !a.startsWith('--')) ?? DEFAULT_LEGS, command === 'build');
    else { console.error('usage: race-legs.mjs build|check [legs.json]'); process.exitCode = 2; }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

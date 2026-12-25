#!/usr/bin/env node
/**
 * Corridor generator: lane counts, medians and the other-direction carriageway.
 *
 *   node scripts/corridor-sections.mjs build [tools/corridor/hope-highway-1.json]
 *   node scripts/corridor-sections.mjs check [tools/corridor/hope-highway-1.json]
 *   node scripts/corridor-sections.mjs from-overpass --overpass ways.json [--spec tools/corridor/hope-highway-1.json]
 *   node scripts/corridor-sections.mjs water-levels [--spec ...] [--tiles assets/geodata/hope-drive/world/stream-pilot]
 *
 * `build` validates a corridor JSON file against its packaged route and writes
 * src/world/generated/<name>.ts. `check` fails when the JSON is invalid or the generated
 * module is out of date (the test suite runs it). `from-overpass` reads an Overpass API
 * result saved with `out geom;` and suggests lane sections along the route; it never
 * edits the JSON, so a person reviews each suggestion before copying it in. `water-levels` reads the terrain model under each bridge from the
 * route tiles and suggests water levels and geoid heights for the water crossings.
 * See docs/CORRIDOR-TOOLS.md.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SPEC = 'tools/corridor/hope-highway-1.json';
export const SCHEMA = 'tcr-corridor/1';
export const MAX_LANES = 5;
export const MEDIAN_KINDS = ['concrete-barrier'];
/** Median kinds a median section may give (see src/world/medians.ts). */
export const MEDIAN_SECTION_KINDS = ['concrete-barrier', 'grass', 'w-beam'];
export const GRASS_MEDIAN_BARRIERS = ['none', 'cable'];
export const ROADSIDE_KINDS = ['open'];
/** Inside paved edge to inside paved edge across the default concrete median barrier
 * (two 0.3 m gravel strips and the 0.5 m barrier; src/world/carriageway.ts). */
export const BARRIER_MEDIAN_GAP_M = 1.1;
/** Median widths (inside paved edge to inside paved edge) the renderer draws, by kind. */
export const MEDIAN_WIDTHS = { 'concrete-barrier': [BARRIER_MEDIAN_GAP_M, BARRIER_MEDIAN_GAP_M], grass: [4, 40], 'w-beam': [3, 20] };
export const INTERCHANGE_TYPES = ['diamond', 'half-diamond', 'overpass'];
/** Steepest average ramp grade accepted between the gore and the crossroad. */
export const MAX_RAMP_GRADE = .06;
/** Tightest highway radius at an interchange the ramp geometry is drawn for. */
export const MIN_INTERCHANGE_RADIUS_M = 900;
export const WATER_TONES = ['silty', 'clear', 'sea'];
const EARTH_RADIUS_M = 6371008.8;

/** Optional survey parts (see src/world/corridor-spec.ts); all are data-only. */
export const SURVEY_STATUS = ['checked', 'modelled'];
export const CARRIAGEWAY_LAYOUTS = ['two-lane', 'four-lane-undivided', 'four-lane-divided', 'freeway', 'urban-arterial'];
export const UNDIVIDED_LAYOUTS = ['two-lane', 'four-lane-undivided'];
export const SURVEY_MEDIANS = ['none', 'painted', 'concrete-barrier', 'cable-barrier', 'grass', 'unknown'];
export const STRUCTURE_KINDS = ['bridge', 'tunnel', 'snowshed', 'wildlife-overpass', 'underpass'];
export const JUNCTION_KINDS = ['interchange', 'at-grade', 'signalized'];
export const AUX_KINDS = ['passing-lane', 'passing-lanes-both-ways', 'climbing-lane'];
export const WILDLIFE_KINDS = ['fence-and-crossings', 'fence'];
export const SCENERY_ZONES = ['coastal-rainforest', 'canyon-transition', 'dry-interior', 'dry-interior-grassland', 'interior-douglas-fir',
  'interior-wet-belt', 'subalpine', 'montane-trench', 'montane-canyon', 'montane', 'foothills-parkland', 'prairie-urban'];
const SPAN_LISTS = ['carriageways', 'auxiliaryLanes', 'structures', 'grades', 'wildlife', 'speedLimits', 'scenery'];
const SPOT_LISTS = ['passes', 'junctions', 'fuel'];
export const SURVEY_KEYS = ['frame', ...SPAN_LISTS, ...SPOT_LISTS, 'fuelGaps'];

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const constant = name => name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();

/** Module path written for a corridor JSON file. */
export function generatedPath(specPath) {
  return join('src/world/generated', `${basename(specPath, '.json')}.ts`);
}

/** Returns every problem with a corridor file, checked against its route package. */
export function validateCorridor(spec, route) {
  const errors = [];
  const fail = message => errors.push(message);
  if (!isObject(spec)) return ['Corridor file is not an object'];
  if (spec.schema !== SCHEMA) fail(`schema must be ${SCHEMA}`);
  if (!route || route.id !== spec.routeId) fail(`routeId ${spec.routeId} does not match the route file (${route?.id})`);
  const length = route?.points?.at(-1)?.chainage ?? 0;
  if (!/^\d{4}-\d{2}$/.test(spec.checked ?? '')) fail('checked must be YYYY-MM');
  if (!Array.isArray(spec.licences) || !spec.licences.length || spec.licences.some(l => typeof l !== 'string' || !l.trim())) fail('licences must list the data licences');
  if (!Number.isInteger(spec.minLanesEachWay) || spec.minLanesEachWay < 1 || spec.minLanesEachWay > MAX_LANES) fail(`minLanesEachWay must be 1 to ${MAX_LANES}`);
  if (!(spec.laneTaperM > 0 && spec.laneTaperM <= 1000)) fail('laneTaperM must be between 0 and 1000 m');
  const span = (item, label) => {
    if (!Number.isFinite(item.fromM) || !Number.isFinite(item.toM) || item.fromM < 0 || item.toM > length + 1e-6 || item.toM <= item.fromM) {
      fail(`${label}: fromM/toM must lie in 0..${length.toFixed(1)} with fromM < toM`);
    }
  };
  let previous = -Infinity;
  for (const [i, section] of (Array.isArray(spec.laneSections) ? spec.laneSections : (fail('laneSections must be a list'), [])).entries()) {
    const label = `laneSections[${i}]`;
    if (!isObject(section)) { fail(`${label} is not an object`); continue; }
    span(section, label);
    if (section.fromM < previous) fail(`${label} overlaps or is out of order`);
    previous = section.toM;
    if (section.toM - section.fromM < spec.laneTaperM) fail(`${label} is shorter than the lane taper`);
    if (!Number.isInteger(section.lanes) || section.lanes <= spec.minLanesEachWay || section.lanes > MAX_LANES) fail(`${label}.lanes must be above minLanesEachWay and at most ${MAX_LANES}`);
    if (typeof section.place !== 'string' || !section.place.trim()) fail(`${label}.place is required`);
    if (typeof section.evidence !== 'string' || !section.evidence.trim()) fail(`${label}.evidence is required`);
    if (section.osmWays !== undefined && (!Array.isArray(section.osmWays) || section.osmWays.some(id => !Number.isInteger(id) || id <= 0))) fail(`${label}.osmWays must be positive way ids`);
  }
  previous = -Infinity;
  for (const [i, section] of (Array.isArray(spec.hovSections ?? []) ? spec.hovSections ?? [] : (fail('hovSections must be a list'), [])).entries()) {
    const label = `hovSections[${i}]`;
    if (!isObject(section)) { fail(`${label} is not an object`); continue; }
    span(section, label);
    if (section.fromM < previous) fail(`${label} overlaps or is out of order`);
    previous = section.toM;
    // The HOV lane is one of the lanes of a lane section, beside at least two others.
    const under = (spec.laneSections ?? []).filter(l => l.toM > section.fromM && l.fromM < section.toM);
    if (!under.length || under[0].fromM > section.fromM || under.at(-1).toM < section.toM || under.some((l, k) => l.lanes < 3 || (k > 0 && l.fromM !== under[k - 1].toM))) fail(`${label} must lie on lane sections of three lanes or more`);
    if (!Number.isInteger(section.occupants) || section.occupants < 2 || section.occupants > 3) fail(`${label}.occupants must be 2 or 3`);
    for (const key of ['place', 'evidence']) if (typeof section[key] !== 'string' || !section[key].trim()) fail(`${label}.${key} is required`);
    if (!['modelled', 'checked'].includes(section.status)) fail(`${label}.status must be modelled or checked`);
  }
  if (!isObject(spec.median) || !MEDIAN_KINDS.includes(spec.median.kind)) fail(`median.kind must be one of ${MEDIAN_KINDS.join(', ')} (others need renderer support first)`);
  for (const part of ['median', 'opposite']) {
    if (!isObject(spec[part]) || !['modelled', 'checked'].includes(spec[part].status)) fail(`${part}.status must be modelled or checked`);
    else if (typeof spec[part].note !== 'string' || !spec[part].note.trim()) fail(`${part}.note is required`);
  }
  previous = -Infinity;
  for (const [i, water] of (Array.isArray(spec.waterCrossings) ? spec.waterCrossings : (fail('waterCrossings must be a list'), [])).entries()) {
    const label = `waterCrossings[${i}]`;
    if (!isObject(water)) { fail(`${label} is not an object`); continue; }
    span(water, label);
    if (water.fromM < previous) fail(`${label} overlaps or is out of order`);
    previous = water.toM;
    if (!(water.waterFromM >= water.fromM && water.waterToM <= water.toM && water.waterToM > water.waterFromM)) fail(`${label}: waterFromM/waterToM must lie inside the bridge span`);
    if (route && length) {
      const structureAt = chainage => { const p = route.points.find(q => q.chainage >= chainage); return p?.structure; };
      if (structureAt((water.waterFromM + water.waterToM) / 2) !== 'bridge') fail(`${label} does not lie on a bridge of the route`);
    }
    if (typeof water.name !== 'string' || !water.name.trim()) fail(`${label}.name is required`);
    if (!Number.isFinite(water.levelCGVD2013M) || water.levelCGVD2013M < -5 || water.levelCGVD2013M > 1500) fail(`${label}.levelCGVD2013M must be a height in metres`);
    if (!Number.isFinite(water.geoidM) || water.geoidM < -40 || water.geoidM > 0) fail(`${label}.geoidM must be the geoid height at the crossing (about -17 to -20 m in the Lower Mainland)`);
    if (!(water.halfWidthM >= 20 && water.halfWidthM <= 3000)) fail(`${label}.halfWidthM must be 20 to 3000 m`);
    if (!(water.carveM >= 0 && water.carveM <= 10)) fail(`${label}.carveM must be 0 to 10 m`);
    if (!WATER_TONES.includes(water.tone)) fail(`${label}.tone must be one of ${WATER_TONES.join(', ')}`);
    if (typeof water.evidence !== 'string' || !water.evidence.trim()) fail(`${label}.evidence is required`);
    if (!['modelled', 'checked'].includes(water.status)) fail(`${label}.status must be modelled or checked`);
    if (water.clearSpanM !== undefined && !(water.clearSpanM > 0 && water.clearSpanM <= water.toM - water.fromM)) fail(`${label}.clearSpanM must be a length on the bridge`);
  }
  previous = -Infinity;
  for (const [i, exclusion] of (Array.isArray(spec.opposite?.exclusions) ? spec.opposite.exclusions : (fail('opposite.exclusions must be a list'), [])).entries()) {
    const label = `opposite.exclusions[${i}]`;
    span(exclusion, label);
    if (exclusion.fromM < previous) fail(`${label} overlaps or is out of order`);
    previous = exclusion.toM;
    if (typeof exclusion.reason !== 'string' || !exclusion.reason.trim()) fail(`${label}.reason is required`);
  }
  errors.push(...validateMedians(spec, route));
  if (spec.frame !== undefined) validateFrame(spec, route, fail);
  validateSurvey(spec, length, fail);
  if (spec.interchanges !== undefined) errors.push(...validateInterchanges(spec, route));
  return errors;
}

/** Chainage reach of each interchange: its ramps' tapers and parallel lanes. */
function interchangeExtents(spec) {
  const d = spec.interchangeDefaults ?? { taperM: 0, decelParallelM: 0, accelParallelM: 0 };
  return (Array.isArray(spec.interchanges) ? spec.interchanges : []).map(item => {
    let from = item.chainageM - 60, to = item.chainageM + 60;
    for (const ramp of Array.isArray(item.ramps) ? item.ramps : []) {
      const parallel = ramp.parallelM ?? (ramp.kind === 'off' ? d.decelParallelM : d.accelParallelM), sign = Math.sign(item.chainageM - ramp.goreM);
      const end = ramp.goreM - sign * (parallel + d.taperM);
      from = Math.min(from, end, ramp.goreM); to = Math.max(to, end, ramp.goreM);
    }
    return { id: item.id, fromM: from, toM: to };
  });
}

/** Problems with the median and roadside sections. A median that widens or narrows does so
 * over `medianTaperM` beyond the section's end, which must stay clear of interchanges (their
 * ramps follow the carriageway edges), tunnels and other sections. */
export function validateMedians(spec, route) {
  const errors = [], fail = message => errors.push(message);
  const length = route?.points?.at(-1)?.chainage ?? 0;
  const profile = route?.points?.length ? routeProfile(route) : null;
  const text = (item, key, label) => { if (typeof item[key] !== 'string' || !item[key].trim()) fail(`${label}.${key} is required`); };
  const sources = (item, label) => { if (item.sources !== undefined && (!Array.isArray(item.sources) || item.sources.some(x => typeof x !== 'string' || !x.trim()))) fail(`${label}.sources must be a list of source names`); };
  const spanOk = (item, label) => {
    if (!Number.isFinite(item.fromM) || !Number.isFinite(item.toM) || item.fromM < 0 || item.toM > length + 1e-6 || item.toM <= item.fromM) { fail(`${label}: fromM/toM must lie in 0..${length.toFixed(1)} with fromM < toM`); return false; }
    return true;
  };
  if (spec.medianSections !== undefined) {
    const taper = spec.medianTaperM;
    if (!(taper >= 100 && taper <= 1000)) fail('medianTaperM must be 100 to 1000 m when medianSections are given');
    if (!Array.isArray(spec.medianSections)) fail('medianSections must be a list');
    const sections = Array.isArray(spec.medianSections) ? spec.medianSections : [];
    const extents = interchangeExtents(spec);
    let previous = null;
    for (const [i, section] of sections.entries()) {
      const label = `medianSections[${i}]`;
      if (!isObject(section)) { fail(`${label} is not an object`); continue; }
      if (!spanOk(section, label)) continue;
      if (!MEDIAN_SECTION_KINDS.includes(section.kind)) { fail(`${label}.kind must be one of ${MEDIAN_SECTION_KINDS.join(', ')}`); continue; }
      const [lo, hi] = MEDIAN_WIDTHS[section.kind];
      if (!(section.widthM >= lo && section.widthM <= hi)) fail(`${label}.widthM must be ${lo === hi ? lo : `${lo} to ${hi}`} m for ${section.kind}`);
      if (section.kind === 'grass' ? !GRASS_MEDIAN_BARRIERS.includes(section.barrier) : section.barrier !== undefined) fail(`${label}.barrier must be ${section.kind === 'grass' ? `one of ${GRASS_MEDIAN_BARRIERS.join(', ')}` : 'left out'} for ${section.kind}`);
      text(section, 'place', label); text(section, 'evidence', label); sources(section, label);
      if (!['modelled', 'checked'].includes(section.status)) fail(`${label}.status must be modelled or checked`);
      if (section.toM - section.fromM < taper) fail(`${label} is shorter than the median taper`);
      const touches = previous && Math.abs(previous.toM - section.fromM) < 1e-6;
      if (previous && section.fromM < previous.toM - 1e-6) fail(`${label} overlaps or is out of order`);
      else if (previous && !touches && section.fromM - previous.toM < 2 * taper) fail(`${label} starts within two median tapers of the previous section; make them touch or move them apart`);
      if (touches && previous.widthM !== section.widthM) fail(`${label} touches the previous section with another width; the width may only change over a taper`);
      // Ends where the width changes: the taper runs beyond the end, from the old width to the new.
      const ends = [];
      if (!touches) ends.push([section.fromM - taper, section.fromM]);
      const next = sections[i + 1];
      if (!(isObject(next) && Math.abs(next.fromM - section.toM) < 1e-6)) ends.push([section.toM, section.toM + taper]);
      for (const [from, to] of ends) {
        if (from < 0 || to > length) fail(`${label}: its taper ${from.toFixed(0)}-${to.toFixed(0)} runs off the route`);
        for (const extent of extents) if (extent.toM > from && extent.fromM < to) fail(`${label}: its taper ${from.toFixed(0)}-${to.toFixed(0)} overlaps interchange ${extent.id} (${extent.fromM.toFixed(0)}-${extent.toM.toFixed(0)})`);
        if (profile && profile.structures(from, to).length) fail(`${label}: its taper ${from.toFixed(0)}-${to.toFixed(0)} runs onto a bridge or tunnel`);
      }
      previous = section;
    }
  }
  if (spec.roadsideSections !== undefined) {
    if (!Array.isArray(spec.roadsideSections)) fail('roadsideSections must be a list');
    let previous = -Infinity;
    for (const [i, section] of (Array.isArray(spec.roadsideSections) ? spec.roadsideSections : []).entries()) {
      const label = `roadsideSections[${i}]`;
      if (!isObject(section)) { fail(`${label} is not an object`); continue; }
      if (!spanOk(section, label)) continue;
      if (section.fromM < previous) fail(`${label} overlaps or is out of order`);
      previous = section.toM;
      if (!ROADSIDE_KINDS.includes(section.outside)) fail(`${label}.outside must be one of ${ROADSIDE_KINDS.join(', ')}`);
      text(section, 'place', label); text(section, 'evidence', label); sources(section, label);
      if (!['modelled', 'checked'].includes(section.status)) fail(`${label}.status must be modelled or checked`);
    }
  }
  return errors;
}

/** Route lookups by chainage on the published package: structure, height and heading. */
function routeProfile(route) {
  const toLocal = projector(route.origin);
  const pts = route.points.map(p => ({ ...toLocal(p), chainage: p.chainage, height: p.height ?? 0, structure: p.structure ?? 'road' }));
  const index = chainage => {
    let low = 0, high = pts.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (pts[mid].chainage <= chainage) low = mid; else high = mid; }
    return low;
  };
  const at = chainage => {
    const i = index(chainage), a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)], t = b.chainage > a.chainage ? (chainage - a.chainage) / (b.chainage - a.chainage) : 0;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, height: a.height + (b.height - a.height) * t, structure: a.structure };
  };
  const heading = chainage => { const a = at(chainage - 25), b = at(chainage + 25); return Math.atan2(b.x - a.x, b.z - a.z); };
  const structures = (from, to) => {
    const found = new Set();
    for (let i = index(from); i < pts.length && pts[i].chainage <= to; i++) if (pts[i].structure !== 'road') found.add(pts[i].structure);
    return [...found];
  };
  return { at, heading, structures };
}

/** Problems with the interchange list: placement, ramp order, room for the lanes, grades. */
export function validateInterchanges(spec, route) {
  const errors = [], fail = message => errors.push(message);
  const length = route?.points?.at(-1)?.chainage ?? 0;
  const d = spec.interchangeDefaults;
  if (!isObject(d)) return ['interchangeDefaults is required with interchanges'];
  for (const [key, lo, hi] of [['taperM', 30, 300], ['decelParallelM', 0, 600], ['accelParallelM', 0, 800], ['terminalOffsetM', 12, 120], ['clearanceM', 5, 8], ['deckDepthM', .6, 3]]) {
    if (!(d[key] >= lo && d[key] <= hi)) fail(`interchangeDefaults.${key} must be between ${lo} and ${hi}`);
  }
  if (!Number.isInteger(d.crossroadLanes) || d.crossroadLanes < 2 || d.crossroadLanes > 6 || d.crossroadLanes % 2) fail('interchangeDefaults.crossroadLanes must be an even number from 2 to 6');
  if (!Array.isArray(spec.interchanges)) return [...errors, 'interchanges must be a list'];
  const profile = routeProfile(route);
  const ids = new Set();
  const excluded = (from, to) => (spec.opposite?.exclusions ?? []).some(e => e.toM > from && e.fromM < to);
  const laneBreaks = (spec.laneSections ?? []).flatMap(s => [s.fromM, s.toM]);
  let previousEnd = -Infinity;
  for (const [i, item] of spec.interchanges.entries()) {
    const label = `interchanges[${i}]`;
    if (!isObject(item)) { fail(`${label} is not an object`); continue; }
    if (typeof item.id !== 'string' || !/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id)) fail(`${label}.id must be a unique lower-case slug`);
    ids.add(item.id);
    for (const key of ['name', 'evidence']) if (typeof item[key] !== 'string' || !item[key].trim()) fail(`${label}.${key} is required`);
    if (typeof item.exit !== 'string') fail(`${label}.exit must be a string`);
    if (!INTERCHANGE_TYPES.includes(item.type)) fail(`${label}.type must be one of ${INTERCHANGE_TYPES.join(', ')}`);
    if (item.crossing !== 'over') fail(`${label}.crossing must be "over" (crossroads under the highway are not drawn yet)`);
    if (!['modelled', 'checked'].includes(item.status)) fail(`${label}.status must be modelled or checked`);
    const x = item.chainageM;
    if (!Number.isFinite(x) || x < 1000 || x > length - 1000) { fail(`${label}.chainageM must lie at least 1 km inside the route`); continue; }
    if (profile.structures(x - 40, x + 40).length) fail(`${label}: the crossroad would cross a highway bridge or tunnel`);
    const ramps = Array.isArray(item.ramps) ? item.ramps : (fail(`${label}.ramps must be a list`), []);
    if (item.type === 'overpass' && ramps.length) fail(`${label}: an overpass has no ramps`);
    if (item.type === 'diamond' && ramps.length !== 4) fail(`${label}: a diamond has four ramps`);
    if (item.type === 'half-diamond' && (ramps.length < 1 || ramps.length > 3)) fail(`${label}: a half-diamond has one to three ramps`);
    let from = x - 60, to = x + 60;
    const seen = new Set();
    for (const [j, ramp] of ramps.entries()) {
      const rl = `${label}.ramps[${j}]`;
      if (!isObject(ramp) || !['with', 'against'].includes(ramp.carriageway) || !['off', 'on'].includes(ramp.kind) || !Number.isFinite(ramp.goreM)) { fail(`${rl} needs carriageway with|against, kind off|on and goreM`); continue; }
      const key = `${ramp.carriageway}-${ramp.kind}`;
      if (seen.has(key)) fail(`${rl} repeats ${key}`);
      seen.add(key);
      // Ramps leave and join on the outside, before and after the crossroad in their own direction of travel.
      const before = (ramp.carriageway === 'with') === (ramp.kind === 'off');
      if (before ? ramp.goreM >= x : ramp.goreM <= x) fail(`${rl}: an ${ramp.kind}-ramp of the ${ramp.carriageway} carriageway must have its gore ${before ? 'before' : 'after'} the crossroad`);
      const reach = Math.abs(x - ramp.goreM);
      if (reach < 220 || reach > 1000) fail(`${rl}: the gore must be 220 to 1000 m from the crossroad (is ${reach.toFixed(0)} m)`);
      const parallel = ramp.parallelM ?? (ramp.kind === 'off' ? d.decelParallelM : d.accelParallelM);
      if (!(parallel >= 0 && parallel <= 800)) fail(`${rl}.parallelM must be 0 to 800`);
      const lane = parallel + d.taperM, sign = Math.sign(x - ramp.goreM);
      const a = Math.min(ramp.goreM, ramp.goreM - sign * lane), b = Math.max(ramp.goreM, x);
      from = Math.min(from, a); to = Math.max(to, b);
      if (profile.structures(a, b).length) fail(`${rl}: its lanes from ${a.toFixed(0)} to ${b.toFixed(0)} m run onto a highway bridge or tunnel`);
      if (ramp.carriageway === 'against' && excluded(a, b)) fail(`${rl}: the other carriageway is not drawn there`);
      // Average climb from the gore to the deck: the highway's own grade plus the crossing height.
      const rise = Math.abs(profile.at(x).height + d.clearanceM + d.deckDepthM - profile.at(ramp.goreM).height);
      if (rise / Math.max(1, reach - 60) > MAX_RAMP_GRADE) fail(`${rl}: the ramp would climb ${rise.toFixed(1)} m in ${reach.toFixed(0)} m, steeper than ${MAX_RAMP_GRADE * 100}%`);
    }
    if (laneBreaks.some(c => c > from - spec.laneTaperM && c < to + spec.laneTaperM)) fail(`${label}: a lane section starts or ends inside the interchange`);
    const turn = Math.abs(((profile.heading(to) - profile.heading(from) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (turn > 1e-6 && (to - from) / turn < MIN_INTERCHANGE_RADIUS_M) fail(`${label}: the highway curves tighter than ${MIN_INTERCHANGE_RADIUS_M} m radius through the interchange`);
    if (from < previousEnd + 100) fail(`${label} overlaps the previous interchange or is out of order`);
    previousEnd = to;
  }
  return errors;
}

function validateFrame(spec, route, fail) {
  const frame = spec.frame;
  if (!isObject(frame) || frame.kind !== 'national-candidate') { fail('frame.kind must be national-candidate'); return; }
  if (typeof frame.file !== 'string' || !frame.file.endsWith('.json.gz')) fail('frame.file must name a national route candidate (.json.gz)');
  if (!isObject(frame.start) || !Number.isFinite(frame.start.lat) || !Number.isFinite(frame.start.lon)) fail('frame.start needs lat and lon');
  if (!(frame.lengthM > 0)) fail('frame.lengthM must be positive');
  if (typeof frame.note !== 'string' || !frame.note.trim()) fail('frame.note is required');
  const length = route?.points?.at(-1)?.chainage ?? 0;
  if (frame.lengthM > 0 && length + 1 < frame.lengthM) fail(`frame.lengthM ${frame.lengthM} runs past the end of the candidate (${length.toFixed(0)} m)`);
}

/** Checks the optional survey lists: spans inside the route, evidence, status, known kinds, sane values. */
function validateSurvey(spec, length, fail) {
  const surveyed = (item, label) => {
    if (typeof item.evidence !== 'string' || !item.evidence.trim()) fail(`${label}.evidence is required`);
    if (!SURVEY_STATUS.includes(item.status)) fail(`${label}.status must be checked or modelled`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.checked ?? '')) fail(`${label}.checked must be YYYY-MM-DD`);
  };
  const inside = value => Number.isFinite(value) && value >= 0 && value <= length + 1e-6;
  const oneOf = (value, allowed, label) => { if (!allowed.includes(value)) fail(`${label} must be one of ${allowed.join(', ')}`); };
  const text = (value, label) => { if (typeof value !== 'string' || !value.trim()) fail(`${label} is required`); };
  const between = (value, lo, hi, label) => { if (!(Number.isFinite(value) && value >= lo && value <= hi)) fail(`${label} must be ${lo} to ${hi}`); };
  const lists = {};
  for (const key of [...SPAN_LISTS, ...SPOT_LISTS, 'fuelGaps']) {
    if (spec[key] === undefined) continue;
    if (!Array.isArray(spec[key])) { fail(`${key} must be a list`); continue; }
    lists[key] = spec[key];
    let previous = -Infinity;
    for (const [i, item] of spec[key].entries()) {
      const label = `${key}[${i}]`;
      if (!isObject(item)) { fail(`${label} is not an object`); continue; }
      if (key === 'fuelGaps') {
        if (!inside(item.fromM) || !inside(item.toM) || item.toM <= item.fromM) fail(`${label}: fromM/toM must lie in 0..${length.toFixed(1)} with fromM < toM`);
        text(item.note, `${label}.note`); oneOf(item.status, SURVEY_STATUS, `${label}.status`);
        continue;
      }
      surveyed(item, label);
      const at = SPOT_LISTS.includes(key) ? item.atM : item.fromM;
      if (SPOT_LISTS.includes(key)) { if (!inside(item.atM)) fail(`${label}.atM must lie in 0..${length.toFixed(1)}`); }
      else if (!inside(item.fromM) || !inside(item.toM) || item.toM <= item.fromM) fail(`${label}: fromM/toM must lie in 0..${length.toFixed(1)} with fromM < toM`);
      if (at < previous) fail(`${label} is out of order`);
      // Lists that describe one value per stretch may not overlap.
      if (['carriageways', 'auxiliaryLanes', 'speedLimits', 'scenery'].includes(key) && i > 0 && item.fromM < spec[key][i - 1].toM - 1e-6) fail(`${label} overlaps the previous entry`);
      previous = at;
      if (key === 'carriageways') {
        oneOf(item.layout, CARRIAGEWAY_LAYOUTS, `${label}.layout`); oneOf(item.median, SURVEY_MEDIANS, `${label}.median`); text(item.place, `${label}.place`);
        if (!Number.isInteger(item.lanesEachWay) || item.lanesEachWay < 1 || item.lanesEachWay > MAX_LANES) fail(`${label}.lanesEachWay must be 1 to ${MAX_LANES}`);
        if (UNDIVIDED_LAYOUTS.includes(item.layout) && item.median !== 'none' && item.median !== 'painted') fail(`${label}: an undivided layout cannot have a ${item.median} median`);
      } else if (key === 'auxiliaryLanes') { oneOf(item.kind, AUX_KINDS, `${label}.kind`); between(item.totalLanes, 3, 6, `${label}.totalLanes`); }
      else if (key === 'structures') { oneOf(item.kind, STRUCTURE_KINDS, `${label}.kind`); text(item.name, `${label}.name`); }
      else if (key === 'grades') { between(item.percent, -15, 15, `${label}.percent`); text(item.name, `${label}.name`); }
      else if (key === 'wildlife') { oneOf(item.kind, WILDLIFE_KINDS, `${label}.kind`); text(item.name, `${label}.name`); }
      else if (key === 'speedLimits') between(item.kmh, 10, 130, `${label}.kmh`);
      else if (key === 'scenery') { oneOf(item.zone, SCENERY_ZONES, `${label}.zone`); text(item.vegetation, `${label}.vegetation`); }
      else if (key === 'passes') { text(item.name, `${label}.name`); between(item.elevationM, -100, 5000, `${label}.elevationM`); }
      else if (key === 'junctions') { text(item.name, `${label}.name`); oneOf(item.kind, JUNCTION_KINDS, `${label}.kind`); }
      else if (key === 'fuel') text(item.community, `${label}.community`);
    }
  }
  const cw = lists.carriageways;
  if (!cw?.length) return;
  // Carriageways describe the whole frame without gaps, and agree with the lane and opposite data.
  if (Math.abs(cw[0].fromM) > 1 || Math.abs(cw.at(-1).toM - length) > 1) fail(`carriageways must run from 0 to the route end (${length.toFixed(0)} m)`);
  for (let i = 1; i < cw.length; i++) if (Math.abs(cw[i].fromM - cw[i - 1].toM) > 1) fail(`carriageways[${i}] leaves a gap after the previous entry`);
  const undivided = m => cw.some(c => UNDIVIDED_LAYOUTS.includes(c.layout) && m >= c.fromM - 1 && m <= c.toM + 1);
  for (const [i, e] of (spec.opposite?.exclusions ?? []).entries()) if (!undivided(e.fromM) || !undivided(e.toM)) fail(`opposite.exclusions[${i}] is not on an undivided carriageway`);
  for (const [i, c] of cw.entries()) if (UNDIVIDED_LAYOUTS.includes(c.layout) && !(spec.opposite?.exclusions ?? []).some(e => e.fromM <= c.fromM + 1 && e.toM >= c.toM - 1)) fail(`carriageways[${i}] is undivided but the other carriageway is not excluded`);
  for (const [i, s] of (spec.laneSections ?? []).entries()) if (cw.some(c => UNDIVIDED_LAYOUTS.includes(c.layout) && c.fromM < s.toM - 1 && c.toM > s.fromM + 1)) fail(`laneSections[${i}] overlaps an undivided carriageway`);
}

/** The TypeScript module for a validated corridor file. */
export function renderModule(spec, specPath, route = null) {
  const name = `${constant(basename(specPath, '.json'))}_CORRIDOR`;
  const section = s => ({ fromM: s.fromM, toM: s.toM, lanes: s.lanes, place: s.place, evidence: s.evidence, ...(s.osmWays ? { osmWays: s.osmWays } : {}) });
  const body = {
    routeId: spec.routeId,
    minLanesEachWay: spec.minLanesEachWay,
    laneTaperM: spec.laneTaperM,
    laneSections: spec.laneSections.map(section),
    ...(spec.hovSections ? { hovSections: spec.hovSections.map(h => ({ fromM: h.fromM, toM: h.toM, occupants: h.occupants, place: h.place, evidence: h.evidence, ...(h.sources ? { sources: h.sources } : {}), status: h.status })) } : {}),
    median: { kind: spec.median.kind, status: spec.median.status, note: spec.median.note },
    ...(spec.medianSections ? {
      medianTaperM: spec.medianTaperM,
      medianSections: spec.medianSections.map(m => ({ fromM: m.fromM, toM: m.toM, kind: m.kind, widthM: m.widthM, ...(m.barrier ? { barrier: m.barrier } : {}),
        place: m.place, evidence: m.evidence, ...(m.sources ? { sources: m.sources } : {}), status: m.status })),
    } : {}),
    ...(spec.roadsideSections ? {
      roadsideSections: spec.roadsideSections.map(r => ({ fromM: r.fromM, toM: r.toM, outside: r.outside, place: r.place, evidence: r.evidence, ...(r.sources ? { sources: r.sources } : {}), status: r.status })),
    } : {}),
    waterCrossings: spec.waterCrossings.map(w => ({
      name: w.name, fromM: w.fromM, toM: w.toM, waterFromM: w.waterFromM, waterToM: w.waterToM, levelCGVD2013M: w.levelCGVD2013M, geoidM: w.geoidM,
      halfWidthM: w.halfWidthM, carveM: w.carveM, tone: w.tone, evidence: w.evidence, status: w.status,
      ...(w.clearSpanM ? { clearSpanM: w.clearSpanM } : {}),
    })),
    opposite: { status: spec.opposite.status, note: spec.opposite.note, exclusions: spec.opposite.exclusions.map(e => ({ fromM: e.fromM, toM: e.toM, reason: e.reason })) },
    checked: spec.checked,
    licences: spec.licences,
    ...(spec.interchanges ? {
      interchangeDefaults: spec.interchangeDefaults,
      interchanges: spec.interchanges.map(i => ({
        id: i.id, exit: i.exit, name: i.name, chainageM: i.chainageM, type: i.type, crossing: i.crossing,
        ramps: i.ramps.map(r => ({ carriageway: r.carriageway, kind: r.kind, goreM: r.goreM, ...(r.parallelM !== undefined ? { parallelM: r.parallelM } : {}) })),
        status: i.status, evidence: i.evidence,
      })),
    } : {}),
    ...renderSurvey(spec, route),
  };
  const surveyed = SURVEY_KEYS.some(key => spec[key] !== undefined);
  const type = surveyed ? 'SurveyedCorridorSpec' : 'CorridorSpec';
  return [
    `// Generated by scripts/corridor-sections.mjs from ${specPath.replaceAll('\\', '/')}. Do not edit;`,
    '// change the JSON file and run `npm run corridor:build`.',
    `import type { ${type} } from '../corridor-spec';`,
    '',
    `export const ${name}: ${type} = ${JSON.stringify(body, null, 2)};`,
    '',
  ].join('\n');
}

/** Survey parts for the generated module, with latitude and longitude added from the route. */
function renderSurvey(spec, route) {
  const out = {};
  if (!SURVEY_KEYS.some(key => spec[key] !== undefined)) return out;
  const locate = route ? routeLocator(route) : null;
  if (spec.frame) out.frame = spec.frame;
  for (const key of [...SPAN_LISTS, ...SPOT_LISTS, 'fuelGaps']) {
    if (spec[key] === undefined) continue;
    out[key] = spec[key].map(item => {
      if (!locate || key === 'fuelGaps') return item;
      return SPOT_LISTS.includes(key) ? { ...item, geo: locate(item.atM) } : { ...item, geo: { from: locate(item.fromM), to: locate(item.toM) } };
    });
  }
  return out;
}

/** Chainage to WGS84 along a route's points (linear between points, 6 decimals). */
export function routeLocator(route) {
  const pts = route.points;
  return chainage => {
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].chainage <= chainage) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[hi], t = Math.max(0, Math.min(1, (chainage - a.chainage) / ((b.chainage - a.chainage) || 1)));
    const round = v => Math.round(v * 1e6) / 1e6;
    return { lat: round(a.lat + (b.lat - a.lat) * t), lon: round(a.lon + (b.lon - a.lon) * t) };
  };
}

/**
 * The route a corridor file is checked against: its packaged route file, or, for a file with a
 * frame, the stretch of the national route candidate starting nearest frame.start, rechained
 * from 0 and cut at frame.lengthM.
 */
export function routeForSpec(spec) {
  if (!spec.frame) return loadJson(spec.routeFile);
  const { file, start, lengthM } = spec.frame;
  const candidate = JSON.parse(gunzipSync(readFileSync(resolve(ROOT, file))).toString('utf8'));
  const points = candidate.points;
  const k = Math.PI / 180 * EARTH_RADIUS_M, c = Math.cos(start.lat * Math.PI / 180);
  let first = 0, best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot((points[i][0] - start.lon) * k * c, (points[i][1] - start.lat) * k);
    if (d < best) { best = d; first = i; }
  }
  const zero = points[first][2], out = [];
  for (let i = first; i < points.length; i++) {
    const [lon, lat, chain] = points[i], chainage = chain - zero;
    if (chainage > lengthM) {
      const [plon, plat, pchain] = points[i - 1], t = (lengthM - (pchain - zero)) / (chain - pchain);
      out.push({ lat: plat + (lat - plat) * t, lon: plon + (lon - plon) * t, chainage: lengthM });
      break;
    }
    out.push({ lat, lon, chainage });
  }
  return { id: spec.routeId, origin: { lat: out[0].lat, lon: out[0].lon, height: 0 }, points: out, startOffsetM: best };
}

export function loadJson(path) {
  return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
}

/** Local east/north metres around the route origin, good to a few cm over a corridor. */
function projector(origin) {
  const k = Math.PI / 180 * EARTH_RADIUS_M, c = Math.cos(origin.lat * Math.PI / 180);
  return ({ lat, lon }) => ({ x: (lon - origin.lon) * k * c, z: (lat - origin.lat) * k });
}

/** Projects points onto a route centreline (nearest segment within a search radius). */
export function routeProjector(route, cellM = 100) {
  const toLocal = projector(route.origin);
  const pts = route.points.map(p => ({ ...toLocal(p), chainage: p.chainage }));
  const grid = new Map();
  const key = (i, j) => `${i},${j}`;
  for (let s = 1; s < pts.length; s++) {
    const a = pts[s - 1], b = pts[s];
    for (let i = Math.floor(Math.min(a.x, b.x) / cellM); i <= Math.floor(Math.max(a.x, b.x) / cellM); i++) {
      for (let j = Math.floor(Math.min(a.z, b.z) / cellM); j <= Math.floor(Math.max(a.z, b.z) / cellM); j++) {
        const list = grid.get(key(i, j)) ?? [];
        list.push(s); grid.set(key(i, j), list);
      }
    }
  }
  return point => {
    const p = toLocal(point);
    const ci = Math.floor(p.x / cellM), cj = Math.floor(p.z / cellM);
    let best = null;
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const s of grid.get(key(i, j)) ?? []) {
      const a = pts[s - 1], b = pts[s], dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1e-12;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
      const qx = a.x + dx * t, qz = a.z + dz * t, distance = Math.hypot(p.x - qx, p.z - qz);
      if (!best || distance < best.distance) {
        const heading = Math.atan2(dx, dz);
        // Positive lateral is to the right of the direction of travel.
        const lateral = (p.x - qx) * Math.cos(heading) - (p.z - qz) * Math.sin(heading);
        best = { chainage: a.chainage + (b.chainage - a.chainage) * t, distance, lateral, heading, x: p.x, z: p.z };
      }
    }
    return best;
  };
}

/** Through lanes a way carries in one direction, or null when the tags do not say. */
export function directionalLanes(tags) {
  const number = value => { const n = Number.parseInt(value, 10); return Number.isInteger(n) && n > 0 ? n : null; };
  const oneway = tags.oneway === 'yes' || tags.oneway === '1' || (tags.highway === 'motorway' && tags.oneway !== 'no');
  if (oneway) return number(tags.lanes);
  return number(tags['lanes:forward']);
}

/**
 * Suggests lane sections from an Overpass `out geom` result. Ways are matched when they are
 * motorway or trunk carriageways running close to and alongside the route; each direction's
 * through-lane count is sampled every `binM` metres, short changes (ramps, merges) are
 * folded into their neighbours, and the runs above `minLanes` come back as sections.
 */
export function lanesFromOverpass(route, overpass, options = {}) {
  const { binM = 20, minRunM = 400, maxOffsetM = 40, minLanes = 2, highways = ['motorway', 'trunk'] } = options;
  const project = routeProjector(route);
  const length = route.points.at(-1).chainage, bins = Math.ceil(length / binM);
  const lanes = { with: new Array(bins).fill(0), against: new Array(bins).fill(0) };
  const ways = { with: Array.from({ length: bins }, () => new Set()), against: Array.from({ length: bins }, () => new Set()) };
  let matched = 0;
  for (const way of overpass.elements ?? []) {
    if (way.type !== 'way' || !Array.isArray(way.geometry) || !way.tags || !highways.includes(way.tags.highway)) continue;
    const count = directionalLanes(way.tags);
    if (!count) continue;
    let used = false;
    for (let v = 1; v < way.geometry.length; v++) {
      const a = project(way.geometry[v - 1]), b = project(way.geometry[v]);
      if (!a || !b || a.distance > maxOffsetM || b.distance > maxOffsetM) continue;
      const along = Math.cos(Math.atan2(b.x - a.x, b.z - a.z) - a.heading);
      if (Math.abs(along) < .7) continue; // a crossing or ramp, not a parallel carriageway
      const side = along > 0 ? 'with' : 'against';
      const lo = Math.max(0, Math.floor(Math.min(a.chainage, b.chainage) / binM)), hi = Math.min(bins - 1, Math.floor(Math.max(a.chainage, b.chainage) / binM));
      for (let i = lo; i <= hi; i++) { lanes[side][i] = Math.max(lanes[side][i], count); ways[side][i].add(way.id); }
      used = true;
    }
    if (used) matched++;
  }
  const runs = side => {
    let list = [];
    for (let i = 0; i < bins; i++) {
      const last = list.at(-1);
      if (last && last.lanes === lanes[side][i]) { last.to = i + 1; for (const id of ways[side][i]) last.ways.add(id); }
      else list.push({ from: i, to: i + 1, lanes: lanes[side][i], ways: new Set(ways[side][i]) });
    }
    // Fold short runs into the longer neighbour until every run is long enough.
    for (let changed = true; changed;) {
      changed = false;
      const shortest = list.reduce((best, run, i) => (run.to - run.from) * binM < minRunM && (best < 0 || run.to - run.from < list[best].to - list[best].from) ? i : best, -1);
      if (shortest < 0 || list.length < 2) break;
      const run = list[shortest], before = list[shortest - 1], after = list[shortest + 1];
      const into = !after || (before && before.to - before.from >= after.to - after.from) ? before : after;
      into.from = Math.min(into.from, run.from); into.to = Math.max(into.to, run.to);
      list.splice(shortest, 1);
      const merged = [];
      for (const r of list) {
        const last = merged.at(-1);
        if (last && last.lanes === r.lanes) { last.to = r.to; for (const id of r.ways) last.ways.add(id); }
        else merged.push(r);
      }
      list = merged; changed = true;
    }
    return list.map(r => ({ fromM: Math.round(r.from * binM), toM: Math.round(Math.min(length, r.to * binM)), lanes: r.lanes, osmWays: [...r.ways].sort((x, y) => x - y) }));
  };
  const suggest = side => runs(side).filter(r => r.lanes > minLanes).map(r => ({
    fromM: r.fromM, toM: r.toM, lanes: r.lanes, place: '',
    evidence: `OSM ways ${r.osmWays.join(', ')}: lanes=${r.lanes} (suggested by corridor-sections from-overpass; check and name the place)`,
    osmWays: r.osmWays,
  }));
  const unmapped = side => runs(side).filter(r => r.lanes === 0).map(r => ({ fromM: r.fromM, toM: r.toM }));
  return { routeId: route.id, matchedWays: matched, laneSections: suggest('with'), against: suggest('against'), unmapped: { with: unmapped('with'), against: unmapped('against') } };
}

/**
 * Terrain heights under each water crossing, read from the route tiles. The 30 m terrain
 * model flattens large rivers and the sea to their surface, so a low, flat 5th percentile
 * under the bridge is the water level. Returns suggestions; a person checks them.
 */
export function waterLevelsFromTiles(spec, tilesDir) {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, tilesDir, 'manifest.json'), 'utf8'));
  const cache = new Map();
  const tile = chainage => {
    const d = manifest.tiles.find(t => chainage >= t.startChainage && chainage < t.endChainage) ?? manifest.tiles.at(-1);
    if (!cache.has(d.id)) cache.set(d.id, JSON.parse(gunzipSync(readFileSync(resolve(ROOT, tilesDir, basename(d.path)))).toString('utf8')));
    return cache.get(d.id);
  };
  return spec.waterCrossings.map(w => {
    const ground = [], geoid = [];
    for (let chainage = w.waterFromM; chainage <= w.waterToM; chainage += 10) {
      for (const sample of tile(chainage).samples) if (Math.abs(sample[2] - chainage) <= 6) { ground.push(sample[3]); geoid.push(sample[4] - sample[3]); }
    }
    ground.sort((a, b) => a - b);
    const q = f => ground.length ? +ground[Math.floor(f * (ground.length - 1))].toFixed(2) : null;
    const geoidM = geoid.length ? +(geoid.reduce((a, b) => a + b, 0) / geoid.length).toFixed(2) : null;
    return { name: w.name, fromM: w.fromM, toM: w.toM, groundUnderRoadCGVD2013M: { min: q(0), p05: q(.05), median: q(.5) }, suggestedLevelCGVD2013M: q(.05) === null ? null : +(q(.05) + .3).toFixed(1), geoidM, current: { levelCGVD2013M: w.levelCGVD2013M, geoidM: w.geoidM } };
  });
}

/** Differences between a corridor file's sections and suggested ones, in words. */
export function compareSections(current, suggested) {
  const notes = [];
  for (const s of suggested) {
    const overlap = current.filter(c => c.toM > s.fromM && c.fromM < s.toM);
    if (!overlap.length) notes.push(`new: ${s.fromM}-${s.toM} m has ${s.lanes} lanes`);
    for (const c of overlap) if (c.lanes !== s.lanes) notes.push(`differs: ${c.place} (${c.fromM}-${c.toM} m) has ${c.lanes} lanes, OSM suggests ${s.lanes} over ${s.fromM}-${s.toM} m`);
  }
  for (const c of current) if (!suggested.some(s => s.toM > c.fromM && s.fromM < c.toM)) notes.push(`not in OSM data: ${c.place} (${c.fromM}-${c.toM} m)`);
  return notes;
}

function build(specPath, write) {
  const spec = loadJson(specPath), route = routeForSpec(spec);
  const errors = validateCorridor(spec, route);
  if (errors.length) throw new Error(`${specPath} is not valid:\n- ${errors.join('\n- ')}`);
  const out = generatedPath(specPath), text = renderModule(spec, specPath, route);
  let current = null;
  try { current = readFileSync(resolve(ROOT, out), 'utf8'); } catch { /* not generated yet */ }
  if (write) {
    mkdirSync(dirname(resolve(ROOT, out)), { recursive: true });
    if (current !== text) writeFileSync(resolve(ROOT, out), text);
    console.log(`${current === text ? 'unchanged' : 'wrote'} ${out}`);
  } else if (current !== text) {
    throw new Error(`${out} is out of date with ${specPath}; run npm run corridor:build`);
  } else console.log(`${out} matches ${specPath}`);
}

/** True when the generated module matches its corridor file. Used by the tests. */
export function corridorIsCurrent(specPath = DEFAULT_SPEC) {
  const spec = loadJson(specPath), route = routeForSpec(spec);
  const errors = validateCorridor(spec, route);
  if (errors.length) return { ok: false, errors };
  let current = '';
  try { current = readFileSync(resolve(ROOT, generatedPath(specPath)), 'utf8'); } catch { /* missing */ }
  return current === renderModule(spec, specPath, route) ? { ok: true, errors: [] } : { ok: false, errors: [`${generatedPath(specPath)} is out of date`] };
}

function argument(args, name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') build(args.find(a => !a.startsWith('--')) ?? DEFAULT_SPEC, command === 'build');
    else if (command === 'from-overpass') {
      const specPath = argument(args, '--spec', DEFAULT_SPEC), file = argument(args, '--overpass');
      if (!file) throw new Error('from-overpass needs --overpass <saved Overpass JSON>');
      const spec = loadJson(specPath), route = loadJson(argument(args, '--route', spec.routeFile));
      const result = lanesFromOverpass(route, JSON.parse(readFileSync(resolve(file), 'utf8')), {
        minRunM: Number(argument(args, '--min-run', 400)), maxOffsetM: Number(argument(args, '--max-offset', 40)), minLanes: spec.minLanesEachWay,
      });
      console.log(JSON.stringify({ ...result, differences: compareSections(spec.laneSections, result.laneSections) }, null, 2));
    } else if (command === 'water-levels') {
      const spec = loadJson(argument(args, '--spec', DEFAULT_SPEC));
      console.log(JSON.stringify(waterLevelsFromTiles(spec, argument(args, '--tiles', join(dirname(spec.routeFile), 'stream-pilot'))), null, 2));
    } else {
      console.error('usage: corridor-sections.mjs build|check [corridor.json] | from-overpass --overpass file.json [--spec corridor.json] | water-levels');
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

#!/usr/bin/env node
/**
 * Roadside vegetation generator: which kind of planting stands beside each stretch of a
 * packaged route, and where no tree may stand because the route crosses water.
 *
 *   node scripts/vegetation-stretches.mjs build [tools/vegetation/hope-highway-1.json]
 *   node scripts/vegetation-stretches.mjs check [tools/vegetation/hope-highway-1.json]
 *
 * `build` validates a vegetation JSON file against its packaged route and writes
 * src/world/generated/<name>-vegetation.ts. `check` fails when the JSON is invalid or the
 * generated module is out of date (the test suite runs it). See docs/ROADSIDE-VEGETATION.md.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCompanions, sectionOfInput, sectionPaths, vegetationSpec } from './section-inputs.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SPEC = 'tools/vegetation/hope-highway-1.json';
export const SCHEMA = 'tcr-vegetation/1';
export const TREE_SPECIES = [
  'western-red-cedar', 'douglas-fir', 'veteran-red-cedar', 'western-hemlock',
  'bigleaf-maple', 'black-cottonwood', 'red-alder', 'lombardy-poplar',
  'ponderosa-pine', 'big-sagebrush',
  'engelmann-spruce', 'subalpine-fir', 'lodgepole-pine', 'trembling-aspen', 'paper-birch',
];
export const ARRANGEMENTS = ['scatter', 'clumps', 'rows-across', 'row-along'];
/** Trees may be planned no farther than this beyond the verge (the streamed tiles are narrower). */
export const MAX_OFFSET_M = 150;
/** The last stretch may run past the route end by up to this much. */
const END_SLACK_M = 1000;

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const constant = name => name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
const isRange = (value, low, high) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[0] >= low && value[1] <= high && value[0] <= value[1];

/** Module path written for a vegetation JSON file. */
export function generatedPath(specPath) {
  return join('src/world/generated', `${basename(specPath, '.json')}-vegetation.ts`);
}

function validateLayer(layer, label, fail) {
  if (!isObject(layer)) { fail(`${label} is not an object`); return; }
  if (!ARRANGEMENTS.includes(layer.arrangement)) fail(`${label}.arrangement must be one of ${ARRANGEMENTS.join(', ')}`);
  if (!(Number.isFinite(layer.perKm) && layer.perKm >= 0 && layer.perKm <= 1000)) fail(`${label}.perKm must be 0 to 1000`);
  if (!isRange(layer.offsetM, 0, MAX_OFFSET_M)) fail(`${label}.offsetM must be [near, far] within 0..${MAX_OFFSET_M} m`);
  if (!isObject(layer.species) || !Object.keys(layer.species).length) fail(`${label}.species must weight at least one species`);
  else for (const [key, weight] of Object.entries(layer.species)) {
    if (!TREE_SPECIES.includes(key)) fail(`${label}.species has unknown species ${key}`);
    if (!(Number.isFinite(weight) && weight > 0)) fail(`${label}.species.${key} must be a positive weight`);
  }
  if (layer.nearBias !== undefined && !(layer.nearBias >= 0.2 && layer.nearBias <= 5)) fail(`${label}.nearBias must be 0.2 to 5`);
  if (layer.heightScale !== undefined && !(layer.heightScale >= 0.3 && layer.heightScale <= 1.5)) fail(`${label}.heightScale must be 0.3 to 1.5`);
  if (layer.arrangement === 'clumps') {
    if (!isRange(layer.clumpSize, 1, 60) || !layer.clumpSize.every(Number.isInteger)) fail(`${label}.clumpSize must be [min, max] whole trees`);
    if (!(layer.clumpRadiusM > 0 && layer.clumpRadiusM <= 60)) fail(`${label}.clumpRadiusM must be 0 to 60 m`);
  }
  if (layer.arrangement === 'rows-across' || layer.arrangement === 'row-along') {
    if (!(layer.rowSpacingM >= 2 && layer.rowSpacingM <= 50)) fail(`${label}.rowSpacingM must be 2 to 50 m`);
    if (!(layer.rowGaps >= 0 && layer.rowGaps < 1)) fail(`${label}.rowGaps must be 0 to below 1`);
  }
}

/** Returns every problem with a vegetation file, checked against its route package. */
export function validateVegetation(spec, route) {
  const errors = [];
  const fail = message => errors.push(message);
  if (!isObject(spec)) return ['Vegetation file is not an object'];
  if (spec.schema !== SCHEMA) fail(`schema must be ${SCHEMA}`);
  if (!route || route.id !== spec.routeId) fail(`routeId ${spec.routeId} does not match the route file (${route?.id})`);
  const length = route?.points?.at(-1)?.chainage ?? 0;
  if (!['modelled', 'checked'].includes(spec.status)) fail('status must be modelled or checked');
  if (!/^\d{4}-\d{2}$/.test(spec.checked ?? '')) fail('checked must be YYYY-MM');
  if (!Array.isArray(spec.licences) || !spec.licences.length || spec.licences.some(l => typeof l !== 'string' || !l.trim())) fail('licences must list the data licences');
  const profiles = isObject(spec.profiles) ? spec.profiles : (fail('profiles must be an object'), {});
  // Heights for every species a profile plants; any other listed species must be valid too.
  const used = new Set(Object.values(profiles).flatMap(p => (Array.isArray(p?.layers) ? p.layers : []).flatMap(l => isObject(l?.species) ? Object.keys(l.species) : [])));
  for (const key of TREE_SPECIES) if ((used.has(key) || spec.heightsM?.[key] !== undefined) && !isRange(spec.heightsM?.[key], 2, 80)) fail(`heightsM.${key} must be [min, max] metres`);
  for (const key of Object.keys(spec.heightsM ?? {})) if (!TREE_SPECIES.includes(key)) fail(`heightsM has unknown species ${key}`);
  for (const [name, profile] of Object.entries(profiles)) {
    if (!isObject(profile) || typeof profile.label !== 'string' || !profile.label.trim()) { fail(`profiles.${name} needs a label`); continue; }
    if (!Array.isArray(profile.layers)) { fail(`profiles.${name}.layers must be a list`); continue; }
    profile.layers.forEach((layer, i) => validateLayer(layer, `profiles.${name}.layers[${i}]`, fail));
  }
  const stretches = Array.isArray(spec.stretches) ? spec.stretches : (fail('stretches must be a list'), []);
  let previous = 0;
  for (const [i, stretch] of stretches.entries()) {
    const label = `stretches[${i}]`;
    if (!isObject(stretch)) { fail(`${label} is not an object`); continue; }
    if (stretch.fromM !== previous) fail(`${label}.fromM must be ${previous} (stretches run end to end from 0)`);
    if (!(Number.isFinite(stretch.toM) && stretch.toM > stretch.fromM)) fail(`${label}.toM must be after fromM`);
    previous = stretch.toM;
    for (const side of ['left', 'right']) if (!Object.hasOwn(profiles, stretch[side])) fail(`${label}.${side} names unknown profile ${stretch[side]}`);
    if (typeof stretch.place !== 'string' || !stretch.place.trim()) fail(`${label}.place is required`);
    if (typeof stretch.evidence !== 'string' || !stretch.evidence.trim()) fail(`${label}.evidence is required`);
  }
  if (stretches.length && !(previous >= length - 1e-6 && previous <= length + END_SLACK_M)) fail(`stretches must end at the route end (${length.toFixed(1)} m), not ${previous}`);
  const spans = Array.isArray(spec.waterSpans) ? spec.waterSpans : (fail('waterSpans must be a list'), []);
  for (const [i, span] of spans.entries()) {
    const label = `waterSpans[${i}]`;
    if (!isObject(span)) { fail(`${label} is not an object`); continue; }
    if (!(Number.isFinite(span.fromM) && Number.isFinite(span.toM) && span.fromM >= 0 && span.toM <= length && span.toM > span.fromM)) fail(`${label}: fromM/toM must lie in 0..${length.toFixed(1)} with fromM < toM`);
    if (!(span.halfWidthM > 0 && span.halfWidthM <= 2000)) fail(`${label}.halfWidthM must be 0 to 2000 m`);
    if (typeof span.name !== 'string' || !span.name.trim()) fail(`${label}.name is required`);
    if (typeof span.evidence !== 'string' || !span.evidence.trim()) fail(`${label}.evidence is required`);
    if (Array.isArray(route?.points) && !route.points.some(p => (p.structure === 'bridge' || p.structure === 'tunnel') && p.chainage >= span.fromM - 60 && p.chainage <= span.toM + 60)) fail(`${label} (${span.name}) is not under a bridge or over a tunnel of the route`);
  }
  return errors;
}

/**
 * The planting as the game reads it (VegetationSpec), keys in a fixed order: the body of the
 * generated module, and the `vegetation` part of a section's companion file
 * (scripts/section-companions.mjs).
 */
export function vegetationBody(spec) {
  const layer = l => ({
    arrangement: l.arrangement, perKm: l.perKm, offsetM: l.offsetM, species: l.species,
    ...(l.nearBias !== undefined ? { nearBias: l.nearBias } : {}),
    ...(l.heightScale !== undefined ? { heightScale: l.heightScale } : {}),
    ...(l.clumpSize !== undefined ? { clumpSize: l.clumpSize } : {}),
    ...(l.clumpRadiusM !== undefined ? { clumpRadiusM: l.clumpRadiusM } : {}),
    ...(l.rowSpacingM !== undefined ? { rowSpacingM: l.rowSpacingM } : {}),
    ...(l.rowGaps !== undefined ? { rowGaps: l.rowGaps } : {}),
  });
  return {
    routeId: spec.routeId,
    status: spec.status,
    checked: spec.checked,
    licences: spec.licences,
    heightsM: Object.fromEntries(TREE_SPECIES.filter(key => spec.heightsM[key] !== undefined).map(key => [key, spec.heightsM[key]])),
    profiles: Object.fromEntries(Object.entries(spec.profiles).map(([key, p]) => [key, { label: p.label, layers: p.layers.map(layer) }])),
    stretches: spec.stretches.map(s => ({ fromM: s.fromM, toM: s.toM, left: s.left, right: s.right, place: s.place, evidence: s.evidence })),
    waterSpans: spec.waterSpans.map(w => ({ fromM: w.fromM, toM: w.toM, name: w.name, halfWidthM: w.halfWidthM, evidence: w.evidence })),
  };
}

export function renderModule(spec, specPath) {
  const name = `${constant(basename(specPath, '.json'))}_VEGETATION`, body = vegetationBody(spec);
  return [
    `// Generated by scripts/vegetation-stretches.mjs from ${specPath.replaceAll('\\', '/')}. Do not edit;`,
    '// change the JSON file and run `npm run vegetation:build`.',
    "import type { VegetationSpec } from '../vegetation-spec';",
    '',
    `export const ${name}: VegetationSpec = ${JSON.stringify(body, null, 2)};`,
    '',
  ].join('\n');
}

export function loadJson(path) {
  return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
}

function build(specPath, write) {
  const spec = loadJson(specPath), section = sectionOfInput(specPath, spec);
  if (section) {
    if (write) throw new Error(`${specPath} belongs to a companion file: run npm run companions:build -- ${section}`);
    const { ok, errors: problems } = sectionIsCurrent(section);
    if (!ok) throw new Error(problems.join('\n'));
    console.log(`the companion file of ${section} matches ${specPath}`);
    return;
  }
  const route = loadJson(spec.routeFile);
  const errors = validateVegetation(spec, route);
  if (errors.length) throw new Error(`${specPath} is not valid:\n- ${errors.join('\n- ')}`);
  const out = generatedPath(specPath), text = renderModule(spec, specPath);
  let current = null;
  try { current = readFileSync(resolve(ROOT, out), 'utf8'); } catch { /* not generated yet */ }
  if (write) {
    mkdirSync(dirname(resolve(ROOT, out)), { recursive: true });
    if (current !== text) writeFileSync(resolve(ROOT, out), text);
    console.log(`${current === text ? 'unchanged' : 'wrote'} ${out}`);
  } else if (current !== text) {
    throw new Error(`${out} is out of date with ${specPath}; run npm run vegetation:build`);
  } else console.log(`${out} matches ${specPath}`);
}

/** The same for a section beyond Banff, whose planting is in its companion file (scripts/section-companions.mjs). */
function sectionIsCurrent(id) {
  const paths = sectionPaths(id), spec = vegetationSpec(id, paths), errors = validateVegetation(spec, loadJson(paths.routeFile));
  if (errors.length) return { ok: false, errors };
  return JSON.stringify(readCompanions(paths)?.vegetation) === JSON.stringify(vegetationBody(spec)) ? { ok: true, errors: [] }
    : { ok: false, errors: [`the companion file of ${id} is out of date with ${paths.vegetation}; run npm run companions:build -- ${id}`] };
}

/** True when the generated module matches its vegetation file. Used by the tests. */
export function vegetationIsCurrent(specPath = DEFAULT_SPEC) {
  const own = loadJson(specPath), section = sectionOfInput(specPath, own);
  if (section) return sectionIsCurrent(section);
  const spec = own;
  const errors = validateVegetation(spec, loadJson(spec.routeFile));
  if (errors.length) return { ok: false, errors };
  let current = '';
  try { current = readFileSync(resolve(ROOT, generatedPath(specPath)), 'utf8'); } catch { /* missing */ }
  return current === renderModule(spec, specPath) ? { ok: true, errors: [] } : { ok: false, errors: [`${generatedPath(specPath)} is out of date`] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') build(args.find(a => !a.startsWith('--')) ?? DEFAULT_SPEC, command === 'build');
    else {
      console.error('usage: vegetation-stretches.mjs build|check [vegetation.json]');
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

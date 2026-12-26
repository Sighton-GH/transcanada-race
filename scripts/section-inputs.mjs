/**
 * Reads the hand-written inputs of a section beyond Banff (tools/hwy1/<id>.json with
 * `surveyedCorridor`): its planting, ground, roadside land use and fuel stops.
 *
 * The forty sections share their kinds of planting and ground, so a section's own files hold
 * only what is its own (which country lies where along the road) and name the shared file they
 * extend. This module puts the two together into the same shapes the older sections write out
 * in full, so the same validators and compilers take both:
 *
 *   tools/vegetation/hwy1-<id>.json        extends tools/vegetation/east-profiles.json
 *   tools/scenery/hwy1-<id>.json           extends tools/scenery/east-ground.json
 *   tools/osm/hwy1-<id>-roadside.json      extends tools/osm/east-roadside-base.json
 *   tools/fuel/hwy1-<id>-stations.json     complete in itself
 *
 * A vegetation stretch names its region; the region (east-roadside-base.json) says which
 * profile each mapped land use gets there. See docs/CORRIDOR-TOOLS.md.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const cached = new Map();
/** A JSON file of the repository; shared base files are read once. */
function readJson(path) { return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')); }
function readShared(path) { if (!cached.has(path)) cached.set(path, readJson(path)); return cached.get(path); }

/** Ids of the sections that carry companion files, in road order. */
export function sectionIds() {
  return readdirSync(resolve(ROOT, 'tools/hwy1')).filter(n => n.endsWith('.json')).map(n => readJson(`tools/hwy1/${n}`))
    .filter(s => s.surveyedCorridor === true).sort((a, b) => a.order - b.order).map(s => s.id);
}

/** Where a section's package and inputs lie. */
export function sectionPaths(id) {
  const dir = `assets/geodata/hwy1-${id}`, world = `${dir}/world`;
  const routes = readdirSync(resolve(ROOT, world)).filter(n => /^route-[0-9a-f]{16}\.json$/.test(n));
  if (routes.length !== 1) throw new Error(`${world} must hold one route file, not ${routes.length}`);
  return {
    id, dir, world, routeId: `hwy1-${id}-dev-v1`, routeFile: `${world}/${routes[0]}`, manifestFile: `${world}/stream-pilot/manifest.json`,
    vegetation: `tools/vegetation/hwy1-${id}.json`, scenery: `tools/scenery/hwy1-${id}.json`,
    roadside: `tools/osm/hwy1-${id}-roadside.json`, stations: `tools/fuel/hwy1-${id}-stations.json`,
    rawDir: `assets/geodata/osm-roadside/hwy1-${id}/raw`, reportFile: `assets/geodata/osm-roadside/hwy1-${id}/report.json`,
    assetDir: `${world}/osm-roadside`, assetPrefix: `hwy1-${id}`,
  };
}
/** The section a tools/ input file belongs to, or null for a file of the older sections. */
export function sectionOfInput(path, spec) {
  if (spec?.base === undefined) return null;
  return /^hwy1-(.+?)(?:-roadside|-stations)?\.json$/.exec(path.replaceAll('\\', '/').split('/').at(-1))?.[1] ?? null;
}

/** `own` over `base`: objects are merged key by key, everything else (lists too) is replaced. */
export function extend(base, own) {
  const out = { ...base };
  for (const [key, value] of Object.entries(own)) out[key] = isObject(value) && isObject(base[key]) ? extend(base[key], value) : value;
  return out;
}

/** A copy of an object without some of its keys. */
export const without = (object, ...keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

function baseOf(path, own, schema) {
  if (typeof own.base !== 'string') throw new Error(`${path} must name the shared file it extends (base)`);
  const base = readShared(own.base);
  if (base.schema !== schema) throw new Error(`${own.base} must have the schema ${schema}`);
  return base;
}

/** The regions of a section: runs of vegetation stretches in one region, each with its profiles per land use. */
function regionsOf(own, sets, path) {
  const regions = [];
  for (const [i, s] of (own.stretches ?? []).entries()) {
    const set = sets[s.region];
    if (!set) throw new Error(`${path}: stretches[${i}].region ${s.region} is not in the roadside base file`);
    const last = regions.at(-1);
    if (last && last.region === s.region && last.toM === s.fromM) last.toM = s.toM;
    else regions.push({ fromM: s.fromM, toM: s.toM, place: s.place, region: s.region, profiles: set.profiles });
  }
  return regions;
}

/**
 * A section's roadside config in full: the shared fetch, sampling, building and class rules with
 * the section's own changes, its file places, and its regions from the vegetation stretches.
 */
export function roadsideConfig(id, paths = sectionPaths(id)) {
  const own = readJson(paths.roadside), base = baseOf(paths.roadside, own, 'tcr-osm-roadside-base/1');
  return {
    ...extend(without(base, 'regionSets', 'schema', 'note'), without(own, 'base')), routeFile: paths.routeFile, vegetationFile: paths.vegetation, assetPrefix: paths.assetPrefix,
    rawDir: paths.rawDir, assetDir: paths.assetDir, assetUrlPrefix: '/world/osm-roadside/', reportFile: paths.reportFile,
    regions: regionsOf(readJson(paths.vegetation), base.regionSets, paths.vegetation),
  };
}

/**
 * A section's planting in full. Only the profiles its stretches and regions can use are kept, in
 * the shared file's order: the planner seeds its trees by a profile's place in the list, so the
 * list must not change when a section's OpenStreetMap data arrives.
 */
export function vegetationSpec(id, paths = sectionPaths(id)) {
  const own = readJson(paths.vegetation), base = baseOf(paths.vegetation, own, 'tcr-vegetation-base/1');
  const osmBase = readShared(readJson(paths.roadside).base), all = { ...base.profiles, ...own.profiles }, used = new Set();
  for (const s of own.stretches ?? []) { used.add(s.left); used.add(s.right); }
  for (const r of regionsOf(own, osmBase.regionSets, paths.vegetation)) for (const profile of Object.values(r.profiles)) used.add(profile);
  const profiles = Object.fromEntries(Object.entries(all).filter(([key]) => used.has(key)));
  const species = new Set(Object.values(profiles).flatMap(p => p.layers.flatMap(l => Object.keys(l.species))));
  const heights = { ...base.heightSets[own.heights], ...own.heightsM };
  if (!base.heightSets[own.heights]) throw new Error(`${paths.vegetation}: heights ${own.heights} is not one of ${Object.keys(base.heightSets).join(', ')}`);
  return {
    ...own, routeFile: paths.routeFile, licences: own.licences ?? base.licences, profiles,
    heightsM: Object.fromEntries(Object.entries(heights).filter(([key]) => species.has(key))),
  };
}

/** A section's ground in full, with only the zones its stretches and its planting name and the materials those use. */
export function scenerySpec(id, paths = sectionPaths(id)) {
  const own = readJson(paths.scenery), base = baseOf(paths.scenery, own, 'tcr-scenery-base/1');
  const zones = { ...base.zones, ...own.zones }, materials = { ...base.materials, ...own.materials };
  const usedZones = new Set((own.stretches ?? []).map(s => s.zone)), used = new Set(), under = own.underPlanting ?? base.underPlanting;
  // Ground that follows the planting on it: only the entries for planting this section can have.
  const planted = under ? Object.fromEntries(Object.entries(under.zones).filter(([profile]) => Object.hasOwn(vegetationSpec(id, paths).profiles, profile))) : {};
  for (const zone of Object.values(planted)) usedZones.add(zone);
  const kept = Object.fromEntries(Object.entries(zones).filter(([key]) => usedZones.has(key)));
  for (const z of Object.values(kept)) {
    for (const key of [z.base, z.northFacing, z.rock, z.talus, z.alpine, z.snow, z.verge?.material]) if (key) used.add(key);
    for (const key of Object.keys(z.patches?.materials ?? {})) used.add(key);
  }
  return {
    blendM: base.blendM, roadCuts: base.roadCuts, rivers: [], ...own, ...(Object.keys(planted).length ? { underPlanting: { reachM: under.reachM, zones: planted } } : {}), routeFile: paths.routeFile, world: paths.world, licences: own.licences ?? base.licences,
    // An unknown name stays in so the validator can say so.
    zones: kept, materials: Object.fromEntries(Object.entries(materials).filter(([key]) => used.has(key))),
  };
}

/** The companion file a section's world folder holds, or null. */
export function companionFile(world) {
  const files = readdirSync(resolve(ROOT, world)).filter(n => /^companions-[0-9a-f]{16}\.json$/.test(n));
  return files.length === 1 ? files[0] : null;
}
/** What a section's companion file says, or null when it has none (or several). */
export function readCompanions(paths) {
  const file = companionFile(paths.world);
  return file ? JSON.parse(readFileSync(resolve(ROOT, join(paths.world, file)), 'utf8')) : null;
}

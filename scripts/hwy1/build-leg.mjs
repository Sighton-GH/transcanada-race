// Builds one development leg of Highway 1 beyond Hope (Hope -> Calgary) as a world package in
// the same format as assets/geodata/hope-drive/world (see tools/geodata/compile_hope_preview.py,
// whose method this follows):
//   route-manifest.json, route-<sha16>.json, terrain-<sha16>.json, stream-pilot/manifest.json and
//   gzip tiles with road, shoulder and terrain meshes (pilotMeshSchema 2).
// Sources (docs/DATA-PROVENANCE.md, "Highway 1 beyond Hope"):
//   - alignment: NRN national route candidate ottawa-v2 (assets/geodata/national-route-candidate-ottawa-v2.json.gz)
//   - road heights: refined ottawa-v2 road profile candidates (MRDEM/HRDEM ground reconstruction, unverified);
//     structures without a numeric candidate are bridged linearly between their approaches (modelled)
//   - ground: CanElevation MRDEM 30 m DTM (scripts/hwy1/mrdem.mjs), geoid offset taken from the profile
//   - lanes and divided sections: tools/corridor/hope-calgary-highway-1.json (carriageways, passing lanes), widths modelled;
//     stages with "surveyedCorridor" read their own tools/corridor/hwy1-<stage>.json (scripts/hwy1/surveyed-stage.mjs)
//   - eastbound carriageway of divided sections: NRN road segments (assets/geodata/national-tch-source.geojson.gz)
// Each stage is described by a data file tools/hwy1/<stage>.json (schema tcr-hwy1-stage/1): the
// candidate knots it runs between, its corridor survey and its vegetation file.
// Usage: node scripts/hwy1/build-leg.mjs --stage cache-creek-kamloops [--output assets/geodata/hwy1-<stage>/world]
//        (--leg is accepted as an alias of --stage)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { LocalFrame, geodeticToEcef, geodesicDistance, toCanadaLambert } from './geo.mjs';
import { Mrdem } from './mrdem.mjs';
import { applyStructureProfiles, loadSurvey, medianInBends, mendJogs, movedGround, moveToEastbound, openGround, openRoadsides, roundCorners, surveyedAttribution, surveyedStageErrors, thin } from './surveyed-stage.mjs';

export const STAGE_DIR = 'tools/hwy1';
export const STAGE_SCHEMA = 'tcr-hwy1-stage/1';
const DIVIDED_LAYOUTS = new Set(['four-lane-divided', 'freeway']);
/** Problems with a stage data file (tools/hwy1/<stage>.json); empty when it is valid. */
export function stageErrors(stage, fileName) {
  const errors = [], at = message => errors.push(`${fileName}: ${message}`);
  if (stage?.schema !== STAGE_SCHEMA) at(`schema must be ${STAGE_SCHEMA}`);
  if (!/^[a-z][a-z0-9-]*$/.test(stage?.id ?? '') || `${stage.id}.json` !== fileName) at('id must be lower-case words and match the file name');
  if (!Number.isInteger(stage?.order) || stage.order < 1) at('order must be a positive integer');
  for (const key of ['title', 'place']) if (typeof stage?.[key] !== 'string' || !stage[key]) at(`${key} is required`);
  const c = stage?.candidate;
  if (!(Number.isFinite(c?.startM) && Number.isFinite(c?.endNearM) && c.endNearM - c.startM > 1000 && c.endNearM - c.startM < 230000)) at('candidate.startM < candidate.endNearM, 1 to 230 km apart');
  if (typeof stage?.corridor !== 'string' || typeof stage?.vegetation !== 'string') at('corridor and vegetation files are required');
  if (stage?.corridorStructures !== undefined && !(Array.isArray(stage.corridorStructures) && stage.corridorStructures.every(n => typeof n === 'string' && n))) at('corridorStructures must be a list of corridor structure names');
  const far = stage?.farTerrainM;
  if (far !== undefined && !(Array.isArray(far) && far.length && far.every((o, i) => Number.isFinite(o) && o > (i ? far[i - 1] : TERRAIN_OFFSETS_M.at(-1)) && o <= 8000))) at('farTerrainM must be increasing offsets beyond 720 m, up to 8000 m');
  if (![undefined, 'beside-road'].includes(stage?.tunnelPortals)) at('tunnelPortals must be beside-road when given');
  const d = stage?.dividedCarriageway;
  for (const message of surveyedStageErrors(stage ?? {})) at(message);
  if (d !== undefined && !stage.surveyedCorridor && !(Array.isArray(d.otherCarriagewayLateralM) && d.otherCarriagewayLateralM.length === 2 && d.otherCarriagewayLateralM[0] > 0
    && d.otherCarriagewayLateralM[1] > d.otherCarriagewayLateralM[0] && d.parallelWithinDeg > 0 && d.parallelWithinDeg < 90 && d.taperM > 0 && [undefined, 'error', 'keep-line'].includes(d.unmatched))) at('dividedCarriageway needs otherCarriagewayLateralM [min, max], parallelWithinDeg and taperM (unmatched: error or keep-line)');
  return errors;
}
/** Every stage data file, in driving order; each stage starts where the one before ends. */
export function loadStages(dir = STAGE_DIR) {
  const stages = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
    const stage = JSON.parse(readFileSync(join(dir, f), 'utf8')), errors = stageErrors(stage, f);
    require(!errors.length, errors.join('; '));
    return stage;
  }).sort((a, b) => a.order - b.order);
  stages.forEach((s, i) => {
    require(s.order === i + 1, `Stage ${s.id} is out of order`);
    if (i) require(s.continues === stages[i - 1].id && s.candidate.startM > stages[i - 1].candidate.startM, `Stage ${s.id} must continue ${stages[i - 1].id}`);
  });
  return stages;
}
const CANDIDATE = 'assets/geodata/national-route-candidate-ottawa-v2.json.gz';
const CANDIDATE_SHA = '5cfa562e30edce981d2b909962e6a5af2b80c46c087a585ef6bad9a4bda4138a';
const PROFILE = 'assets/geodata/national-road-profile-candidates-ottawa-v2-refined-v1.json.gz';
export const SURFACE_RISE_M = .12;
const STATION_M = 12;
const TILE_M = 2200;
const TUNNEL_COVER_M = 8.7;
export const MAX_PASSING_SPAN_M = 3500;
const SHOULDER_EXTRA_M = 1.8, SHOULDER_DROP_M = .08, TERRAIN_BELOW_SHOULDER_M = .25;
/** Lateral terrain columns, metres beyond the shoulder edge: the Hope build reaches 360 m;
 * the canyon legs reach 720 m so the far valley wall is drawn (modelled reach). */
export const TERRAIN_OFFSETS_M = [0, 3, 8, 15, 25, 40, 60, 85, 115, 150, 195, 245, 300, 360, 450, 570, 720];
/** Far columns a stage may add (tools/hwy1/<stage>.json farTerrainM) so the mountains across
 * the valley are drawn: coarse, out to a few kilometres, beyond the 720 m near terrain. */
const FAR_STEP_M = 50, FAR_GROWTH_PER_STATION_M = 60;
const DIVIDED_LIMIT = 'Divided sections follow the eastbound NRN carriageway; the westbound carriageway is mirrored across a concrete median barrier (modelled median type and width); interchange ramps are not drawn.';
const SURVEYED_DIVIDED_LIMIT = 'Divided sections follow the eastbound NRN carriageway; the westbound carriageway is mirrored at the measured distance between the two (at most 70 m of median), with grass where the median is wide and a concrete barrier where it is narrow; interchange ramps are not drawn.';
const BASE_LIMITS = ['Estimated road profile, lane widths, shoulders and earthworks. Not surveyed pavement.',
  'Bridges use estimated straight decks; tunnel cross-sections and portals are modelled. No river surfaces yet.',
  'Two-way undivided highway: lane count from the corridor survey, no-passing centre paint modelled; traffic, scenery and race acceptance are incomplete.'];
const RAD = Math.PI / 180;

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value) + '\n');
const r6 = x => Math.round(x * 1e6) / 1e6;
const require = (ok, message) => { if (!ok) throw new Error(message); };

/** TypeScript helpers shared with the runtime, bundled on the fly so the builder uses the same code. */
async function runtimeHelpers() {
  const result = await esbuild({
    stdin: {
      contents: `export { smoothCentreline, taperWidths } from './src/world/centreline-smoothing.ts';
        export { carriagewayWidthForLanes } from './src/world/carriageway.ts';
        export { HOPE_CALGARY_HIGHWAY_1_CORRIDOR } from './src/world/generated/hope-calgary-highway-1.ts';`,
      resolveDir: process.cwd(), loader: 'ts',
    },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

/** Geodetic from ECEF (WGS84), iterative. */
export function ecefToGeodetic([x, y, z]) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
  const p = Math.hypot(x, y), lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1 - e2)), h = 0;
  for (let i = 0; i < 10; i++) {
    const s = Math.sin(lat), n = a / Math.sqrt(1 - e2 * s * s);
    h = p / Math.cos(lat) - n;
    lat = Math.atan2(z, p * (1 - e2 * n / (n + h)));
  }
  return { lon: lon / RAD, lat: lat / RAD, height: h };
}

const lerp = (a, b, t) => a + (b - a) * t;
/** Linear interpolation of a sorted (axis, values) table. */
function interp(axis, values, s) {
  let lo = 0, hi = axis.length - 1;
  if (s <= axis[0]) return values[0];
  if (s >= axis[hi]) return values[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (axis[mid] <= s) lo = mid; else hi = mid; }
  return lerp(values[lo], values[hi], (s - axis[lo]) / (axis[hi] - axis[lo]));
}
const STRUCTURE = { Bridge: 'bridge', Tunnel: 'tunnel', Snowshed: 'tunnel' };

/** Source alignment between two candidate knots, densified to at most 12 m like the Hope build. */
export function legAlignment(candidate, startM, endNearM) {
  const pts = candidate.points;
  const first = pts.findIndex(p => Math.abs(p[2] - startM) < 1e-3);
  require(first >= 0, 'Leg start is not a candidate knot');
  let last = first;
  for (let i = first; i < pts.length && Math.abs(pts[i][2] - endNearM) < Math.abs(pts[last][2] - endNearM) + 1e-9; i++) last = i;
  const sections = candidate.sourceSections.filter(s => s.endChainage > pts[first][2] && s.startChainage < pts[last][2]);
  const sectionAt = m => sections.find(s => m >= s.startChainage - 1e-6 && m < s.endChainage) ?? sections.at(-1);
  const out = [];
  for (let i = first; i < last; i++) {
    const [lon0, lat0, m0] = pts[i], [lon1, lat1, m1] = pts[i + 1];
    const n = Math.max(1, Math.ceil((m1 - m0) / STATION_M - 1e-9));
    const section = sectionAt((m0 + m1) / 2);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ lon: lerp(lon0, lon1, t), lat: lat0 + (lat1 - lat0) * t, chainage: lerp(m0, m1, t) - startM,
        sourceId: section.sourceId, structure: STRUCTURE[section.structure] ?? 'road' });
    }
  }
  const [lon, lat, m] = pts[last];
  out.push({ lon, lat, chainage: m - startM, sourceId: sectionAt(m - 1e-3).sourceId, structure: out.at(-1).structure });
  out[0].chainage = 0;
  // Very short pieces next to a bend fold the mitred pavement edge (the 1 m stub of a 12 m
  // segment at an 18 degree kink, say). Drop such a station when the chord that replaces it
  // keeps chainage within 0.3% of the geodesic distance, so the alignment itself is unchanged.
  for (let pass = 0; pass < 3; pass++) {
    for (let i = out.length - 2; i >= 1; i--) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if (Math.min(b.chainage - a.chainage, c.chainage - b.chainage) >= 6 || c.chainage - a.chainage > STATION_M) continue;
      const chord = geodesicDistance(a.lon, a.lat, c.lon, c.lat);
      if (Math.abs(c.chainage - a.chainage - chord) / chord < .003) out.splice(i, 1);
    }
  }
  return { points: out, sections, endM: m };
}

/** Road surface (ellipsoidal) and geoid offset along the candidate, from the refined profile.
 * The refined candidates are ground reconstructions: under some bridges they follow the river
 * bed, at some portals and rock cuts they follow the hillside. So the road line is modelled:
 * a dynamic-programming fit on a 12 m axis that minimises the truncated absolute difference
 * (at most TRUNCATE_M per station) to the candidate heights, with every grade within
 * MAX_GRADE; stations on bridges, tunnels and snowsheds carry no cost and are then replaced by
 * straight decks between the fitted approach heights. Isolated wrong stretches are thereby
 * bypassed instead of averaged in. */
export const MAX_GRADE = .085;
const FIT_STEP_M = 12, FIT_MOVES = 4, TRUNCATE_M = 12;
/** `surveyed` (stages with their own survey only): `cleared` structure ranges are ordinary road,
 * and `groundShift` moves the observed heights onto the eastbound carriageway's ground. */
export function profileTables(profile, startM, endM, extraStructures = [], { cleared = [], groundShift = () => 0 } = {}) {
  const near = p => p.endChainage >= startM - 500 && p.startChainage <= endM + 500;
  const rawAxis = [], rawRoad = [], geoidAxis = [], geoid = [];
  for (const p of profile.profiles) {
    if (!near(p) || !p.numericCandidateAvailable) continue;
    for (const [, , m, ortho, ell] of p.samples) {
      if (rawAxis.length && m <= rawAxis.at(-1) + 1e-6) continue;
      rawAxis.push(m); rawRoad.push(ell); geoidAxis.push(m); geoid.push(ell - ortho);
    }
  }
  require(rawAxis[0] <= startM - 100 && rawAxis.at(-1) >= endM + 100, 'Road profile does not cover the leg');
  const structures = profile.profiles.filter(p => near(p) && (p.structure === 'Bridge' || p.structure === 'Tunnel' || p.structure === 'Snowshed') &&
    !cleared.some(c => p.startChainage >= c.fromM - 1 && p.endChainage <= c.toM + 1))
    .map(p => [p.startChainage - 3, p.endChainage + 3]).concat(extraStructures.map(([a, b]) => [a - 3, b + 3])).sort((x, y) => x[0] - y[0]);
  const onStructure = m => structures.some(([s0, e0]) => m >= s0 && m <= e0);
  const n = Math.ceil((endM - startM + 200) / FIT_STEP_M) + 1;
  const axis = Array.from({ length: n }, (_, i) => startM - 100 + i * FIT_STEP_M);
  const obs = axis.map(m => onStructure(m) ? NaN : interp(rawAxis, rawRoad, m) + groundShift(m));
  const finiteObs = obs.filter(Number.isFinite);
  const bin = MAX_GRADE * FIT_STEP_M / FIT_MOVES, low = Math.min(...finiteObs) - 40, bins = Math.ceil((Math.max(...finiteObs) + 40 - low) / bin) + 1;
  const back = new Int8Array(n * bins);
  let cost = new Float64Array(bins), next = new Float64Array(bins);
  const stationCost = (i, k) => Number.isFinite(obs[i]) ? Math.min(TRUNCATE_M, Math.abs(low + k * bin - obs[i])) : 0;
  for (let k = 0; k < bins; k++) cost[k] = stationCost(0, k);
  for (let i = 1; i < n; i++) {
    for (let k = 0; k < bins; k++) {
      let best = Infinity, move = 0;
      for (let d = -FIT_MOVES; d <= FIT_MOVES; d++) {
        const j = k - d;
        if (j < 0 || j >= bins) continue;
        const c = cost[j] + .002 * Math.abs(d); // a tiny preference for flatter lines breaks ties
        if (c < best) { best = c; move = d; }
      }
      next[k] = best + stationCost(i, k); back[i * bins + k] = move;
    }
    [cost, next] = [next, cost];
  }
  let k = 0;
  for (let j = 1; j < bins; j++) if (cost[j] < cost[k]) k = j;
  const road = new Array(n);
  for (let i = n - 1; i >= 0; i--) { road[i] = low + k * bin; k -= back[i * bins + k]; }
  // Straight decks between the fitted approaches, and straight grades across bypassed
  // stretches (more than 6 m from the candidate), between the trusted stations either side.
  const straighten = (i0, i1) => { for (let i = i0 + 1; i < i1; i++) road[i] = road[i0] + (road[i1] - road[i0]) * (i - i0) / (i1 - i0); };
  for (let i = 1; i < n - 1; i++) {
    if (!(Math.abs(road[i] - obs[i]) > 6)) continue;
    let j = i;
    while (j < n - 1 && !(Math.abs(road[j] - obs[j]) <= 6)) j++;
    straighten(i - 1, j); i = j;
  }
  for (const [s0, e0] of structures) {
    const i0 = Math.max(0, Math.floor((s0 - axis[0]) / FIT_STEP_M)), i1 = Math.min(n - 1, Math.ceil((e0 - axis[0]) / FIT_STEP_M));
    straighten(i0, i1);
  }
  const changes = axis.map((m, i) => Number.isFinite(obs[i]) ? Math.abs(road[i] - obs[i]) : 0);
  const sorted = [...changes].sort((x, y) => x - y);
  const cleaning = { method: 'truncated-L1 grade-limited fit', maxGrade: MAX_GRADE, structures: structures.length,
    maxChangeOffDecksM: sorted.at(-1), p99ChangeOffDecksM: sorted[Math.floor(n * .99)], p90ChangeOffDecksM: sorted[Math.floor(n * .9)],
    stationsOver6M: changes.filter(c => c > 6).length, stations: n };
  return { axis, road, geoidAxis, geoid, cleaning, changes };
}

/** Gaussian vertical curves on the estimated profile (18 m sigma), as in the Hope build. */
export function verticalCurves(chainage, heights, sigma = 18) {
  const radius = Math.round(sigma * 3), weights = [];
  for (let o = -radius; o <= radius; o++) weights.push(Math.exp(-.5 * (o / sigma) ** 2));
  const total = weights.reduce((a, b) => a + b, 0);
  const n = heights.length, L = chainage[n - 1];
  // Odd reflection about either end keeps both end heights anchored.
  const at = s => s < 0 ? 2 * heights[0] - interp(chainage, heights, -s) : s > L ? 2 * heights[n - 1] - interp(chainage, heights, 2 * L - s) : interp(chainage, heights, s);
  const out = chainage.map((s, i) => i === 0 || i === n - 1 ? heights[i] : weights.reduce((sum, w, k) => sum + w * at(s + k - radius), 0) / total);
  let maxCorrection = 0, maxGrade = 0;
  for (let i = 0; i < n; i++) maxCorrection = Math.max(maxCorrection, Math.abs(out[i] - heights[i]));
  for (let i = 1; i < n; i++) maxGrade = Math.max(maxGrade, Math.abs(out[i] - out[i - 1]) / (chainage[i] - chainage[i - 1]));
  return { heights: out, maxCorrection, maxGrade };
}

/** Total lanes on the one centreline at each corridor chainage (two-way where undivided). */
export function laneTable(corridor, project) {
  const spans = [];
  for (const c of corridor.carriageways) {
    const lanes = c.layout === 'two-lane' || c.layout === 'four-lane-undivided' || c.layout === 'urban-arterial' ? c.lanesEachWay * 2 : c.lanesEachWay;
    spans.push({ ...project(c.geo), lanes, priority: 0 });
  }
  // NRN NBRLANES marks whole road segments; 3 or 4 lanes over many kilometres of the Fraser
  // Canyon is not the real two-lane highway with short passing lanes. Until imagery or OSM
  // checks are in the corridor file, only spans up to MAX_PASSING_SPAN_M keep the extra lanes.
  for (const a of corridor.auxiliaryLanes) {
    const span = project(a.geo);
    if (span.from !== undefined && span.to - span.from <= MAX_PASSING_SPAN_M) spans.push({ ...span, lanes: a.totalLanes, priority: 1 });
  }
  return chainage => {
    let base, extra = 0;
    for (const s of spans) {
      if (s.from === undefined || chainage < s.from || chainage > s.to) continue;
      if (s.priority === 0) base = s.lanes; else extra = Math.max(extra, s.lanes);
    }
    return Math.max(base ?? 2, extra);
  };
}

function regularTriangles(rows, columns) {
  const out = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < columns - 1; j++) {
      const a = i * columns + j, b = a + columns, c = a + 1, d = b + 1;
      out.push(a, b, c, c, b, d);
    }
  }
  return out;
}

function parseArgs(argv) {
  const args = { cache: 'artifacts/temp/mrdem-cog' };
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i];
  args.leg = args.stage ?? args.leg ?? 'hope-cache-creek';
  args.output ??= `assets/geodata/hwy1-${args.leg}/world`;
  return args;
}

/** Divided sections of the corridor survey, as [from, to] on this alignment (via project). */
export function dividedSpans(corridor, project) {
  const spans = [];
  for (const c of corridor.carriageways) {
    if (!DIVIDED_LAYOUTS.has(c.layout)) continue;
    const span = project(c.geo);
    if (span.from !== undefined && span.to > span.from) spans.push([span.from, span.to]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const s of spans) if (merged.length && s[0] <= merged.at(-1)[1] + 1) merged.at(-1)[1] = Math.max(merged.at(-1)[1], s[1]); else merged.push([...s]);
  return merged;
}

/** Running median of a series, ignoring NaN; NaN where a window holds no value. */
function runningMedian(values, half) {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - half), i + half + 1).filter(Number.isFinite).sort((a, b) => a - b);
    return w.length ? w[w.length >> 1] : NaN;
  });
}

/**
 * Moves the stations of divided spans onto the eastbound carriageway. `lateral(i)` gives the
 * measured offset (metres, right positive) of the other NRN carriageway at station i, or NaN.
 * Gaps are bridged linearly, the series is smoothed, and the shift ramps in and out over
 * taperM inside each span (not at the leg ends). Chainage is rescaled segment by segment so
 * it stays the geodesic length; `sourceM` keeps the candidate chainage for profile lookups.
 * Returns the spans in the new chainage and the applied shifts.
 */
const SHIFT_ROUND = 5;
export function followEastbound(points, spans, lateral, { taperM, length, unmatched = 'error' }) {
  const n = points.length, shift = new Float64Array(n), R = Math.PI / 180, kept = [];
  const inSpan = points.map(p => spans.findIndex(([a, b]) => p.chainage >= a && p.chainage <= b));
  const raw = points.map((_, i) => inSpan[i] >= 0 ? lateral(i) : NaN);
  for (let k = 0; k < spans.length; k++) {
    const idx = inSpan.flatMap((s, i) => s === k ? [i] : []);
    if (!idx.length) continue;
    const series = runningMedian(idx.map(i => raw[i]), 12);
    const known = series.flatMap((v, j) => Number.isFinite(v) ? [j] : []);
    if (!known.length && unmatched === 'keep-line') { kept.push(spans[k].map(Math.round)); continue; }
    require(known.length, `No parallel carriageway found in divided span ${spans[k].map(Math.round).join('-')}`);
    const filled = series.map((v, j) => {
      if (Number.isFinite(v)) return v;
      const before = known.filter(q => q < j).at(-1), after = known.find(q => q > j);
      if (before === undefined) return series[after];
      if (after === undefined) return series[before];
      return series[before] + (series[after] - series[before]) * (j - before) / (after - before);
    });
    // Moving average (about 130 m) for a smooth line.
    const smooth = filled.map((_, j) => { const w = filled.slice(Math.max(0, j - 5), j + 6); return w.reduce((a, b) => a + b, 0) / w.length; });
    const [a, b] = spans[k];
    idx.forEach((i, j) => {
      const s = points[i].chainage;
      const rampIn = a <= 1 ? 1 : Math.min(1, (s - a) / taperM), rampOut = b >= length - 1 ? 1 : Math.min(1, (b - s) / taperM);
      const t = Math.max(0, Math.min(rampIn, rampOut));
      shift[i] = smooth[j] * t * t * (3 - 2 * t);
    });
  }
  const before = points.map(p => ({ lon: p.lon, lat: p.lat, chainage: p.chainage }));
  for (let i = 0; i < n; i++) {
    if (!shift[i]) continue;
    const a = before[Math.max(0, i - 1)], b = before[Math.min(n - 1, i + 1)];
    const h = Math.atan2((b.lon - a.lon) * Math.cos(a.lat * R), b.lat - a.lat);
    const east = Math.cos(h) * shift[i], north = -Math.sin(h) * shift[i];
    points[i].lat += north / 111132.954;
    points[i].lon += east / (111319.488 * Math.cos(points[i].lat * R));
  }
  // The candidate's coarse knots leave 5 to 12 degree corners in the moved line (the
  // runtime corner rounding may move a station by 1.5 m only): average each moved station
  // with its neighbours (triangular weights over about 60 m) to round them.
  const moved = i => shift[Math.max(0, i - SHIFT_ROUND)] || shift[Math.min(n - 1, i + SHIFT_ROUND)] || shift[i];
  const lonLat = points.map(p => [p.lon, p.lat]);
  for (let i = 1; i < n - 1; i++) {
    if (!moved(i)) continue;
    let w = 0, lon = 0, lat = 0;
    for (let k = -SHIFT_ROUND; k <= SHIFT_ROUND; k++) {
      const j = Math.max(0, Math.min(n - 1, i + k)), weight = SHIFT_ROUND + 1 - Math.abs(k);
      w += weight; lon += weight * lonLat[j][0]; lat += weight * lonLat[j][1];
    }
    points[i].lon = lon / w; points[i].lat = lat / w;
  }
  for (let i = 1; i < n; i++) {
    const d0 = before[i].chainage - before[i - 1].chainage;
    if (!moved(i) && !moved(i - 1)) { points[i].chainage = points[i - 1].chainage + d0; continue; }
    const g0 = geodesicDistance(before[i - 1].lon, before[i - 1].lat, before[i].lon, before[i].lat);
    const g1 = geodesicDistance(points[i - 1].lon, points[i - 1].lat, points[i].lon, points[i].lat);
    // Rounding may leave a 12 m station a hair over STATION_M: keep such steps at STATION_M.
    const step = d0 * g1 / g0;
    points[i].chainage = points[i - 1].chainage + (step > STATION_M && step < STATION_M + 1e-4 ? STATION_M : step);
  }
  const remap = m => {
    const i = before.findIndex(p => p.chainage >= m);
    if (i <= 0) return i === 0 ? points[0].chainage : points.at(-1).chainage;
    const t = (m - before[i - 1].chainage) / (before[i].chainage - before[i - 1].chainage);
    return points[i - 1].chainage + t * (points[i].chainage - points[i - 1].chainage);
  };
  const mapped = spans.map(([a, b]) => [remap(a), remap(b)]);
  // Stations moved to the outside of a curve can end up more than STATION_M apart: split them.
  for (let i = points.length - 1; i >= 1; i--) {
    const a = points[i - 1], b = points[i], d = b.chainage - a.chainage;
    if (d <= STATION_M) continue;
    const pieces = Math.ceil(d / STATION_M - 1e-9), extra = [];
    for (let k = 1; k < pieces; k++) {
      const t = k / pieces;
      extra.push({ ...a, lon: lerp(a.lon, b.lon, t), lat: lerp(a.lat, b.lat, t), chainage: lerp(a.chainage, b.chainage, t), sourceM: lerp(a.sourceM, b.sourceM, t), height: lerp(a.height, b.height, t) });
    }
    points.splice(i, 0, ...extra);
  }
  return { spans: mapped, shift, kept };
}

/** Offset (right positive) of the nearest parallel NRN carriageway right of each station. */
async function otherCarriagewayLaterals(frame, local, { otherCarriagewayLateralM: [minM, maxM], parallelWithinDeg }, wanted) {
  const geojson = JSON.parse(gunzipSync(await readFile('assets/geodata/national-tch-source.geojson.gz')));
  const cell = 100, grid = new Map(), segments = [];
  const xs = local.map(p => p[0]), zs = local.map(p => p[2]);
  const box = [Math.min(...xs) - 500, Math.max(...xs) + 500, Math.min(...zs) - 500, Math.max(...zs) + 500];
  for (const f of geojson.features) {
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
    for (const line of lines) {
      const xz = line.map(([lon, lat]) => { const [x, , z] = frame.toLocal(lon, lat, 0); return [x, z]; });
      for (let k = 0; k + 1 < xz.length; k++) {
        const [x0, z0] = xz[k], [x1, z1] = xz[k + 1];
        if (Math.max(x0, x1) < box[0] || Math.min(x0, x1) > box[1] || Math.max(z0, z1) < box[2] || Math.min(z0, z1) > box[3]) continue;
        const id = segments.push([x0, z0, x1, z1]) - 1;
        for (let gx = Math.floor(Math.min(x0, x1) / cell); gx <= Math.floor(Math.max(x0, x1) / cell); gx++)
          for (let gz = Math.floor(Math.min(z0, z1) / cell); gz <= Math.floor(Math.max(z0, z1) / cell); gz++)
            (grid.get(`${gx},${gz}`) ?? grid.set(`${gx},${gz}`, []).get(`${gx},${gz}`)).push(id);
      }
    }
  }
  const cosLimit = Math.cos(parallelWithinDeg * Math.PI / 180);
  return i => {
    if (!wanted(i)) return NaN;
    const a = local[Math.max(0, i - 1)], b = local[Math.min(local.length - 1, i + 1)];
    const h = Math.atan2(b[0] - a[0], b[2] - a[2]), rx = Math.cos(h), rz = -Math.sin(h), fx = Math.sin(h), fz = Math.cos(h);
    const [x, , z] = local[i];
    let best = Infinity;
    const seen = new Set();
    for (let gx = Math.floor((x - maxM) / cell); gx <= Math.floor((x + maxM) / cell); gx++) for (let gz = Math.floor((z - maxM) / cell); gz <= Math.floor((z + maxM) / cell); gz++) {
      for (const id of grid.get(`${gx},${gz}`) ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const [x0, z0, x1, z1] = segments[id], dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
        if (len < 1 || Math.abs((dx * fx + dz * fz) / len) < cosLimit) continue;
        // Where the station's right-hand ray crosses the segment.
        const den = rx * dz - rz * dx;
        if (Math.abs(den) < 1e-9) continue;
        const d = ((x0 - x) * dz - (z0 - z) * dx) / den, u = ((x0 - x) * rz - (z0 - z) * rx) / den;
        if (u < -1e-6 || u > 1 + 1e-6 || d < minM || d > maxM) continue;
        best = Math.min(best, d);
      }
    }
    return Number.isFinite(best) ? best : NaN;
  };
}

/** The stage data file for `id`. */
export function loadStage(id, dir = STAGE_DIR) {
  const stage = loadStages(dir).find(s => s.id === id);
  require(stage, `Unknown stage ${id}`);
  return stage;
}

export async function buildLeg({ leg: legId, output, cache }) {
  const leg = loadStage(legId);
  const candidateBytes = gunzipSync(await readFile(CANDIDATE));
  require(sha(candidateBytes) === CANDIDATE_SHA, 'Unexpected national route candidate');
  const candidate = JSON.parse(candidateBytes);
  const profile = JSON.parse(gunzipSync(await readFile(PROFILE)));
  require(profile.candidateContentSha256 === CANDIDATE_SHA, 'Profile is for another candidate');
  const { smoothCentreline, taperWidths, carriagewayWidthForLanes, HOPE_CALGARY_HIGHWAY_1_CORRIDOR } = await runtimeHelpers();
  const survey = leg.surveyedCorridor ? loadSurvey(leg) : null;
  // A survey's spans are metres from the start knot along the candidate; `geo` is what the shared code below projects.
  const measured = items => items.map(item => ({ ...item, geo: { fromM: item.fromM, toM: item.toM } }));
  const corridor = survey ? { ...survey, carriageways: measured(survey.carriageways), auxiliaryLanes: measured(survey.auxiliaryLanes) } : HOPE_CALGARY_HIGHWAY_1_CORRIDOR;

  const start = leg.candidate.startM;
  const { points, sections, endM } = legAlignment(candidate, start, leg.candidate.endNearM);
  // sourceM: candidate chainage relative to the start, for profile and geoid lookups.
  for (const p of points) p.sourceM = p.chainage;
  for (const c of leg.clearStructures ?? []) for (const p of points) if (p.sourceM + start >= c.fromM && p.sourceM + start <= c.toM) p.structure = 'road';
  const candidateLine = points.map(p => ({ lon: p.lon, lat: p.lat, sourceM: p.sourceM }));
  const eastbound = leg.eastboundLine ? moveToEastbound(points, leg.eastboundLine, start, STATION_M) : null;
  const jogs = survey ? mendJogs(points, STATION_M) : null, corners = survey ? roundCorners(points, STATION_M) : null;
  const surveyedMrdem = survey ? await Mrdem.open(cache) : null;
  const groundShift = eastbound?.stations ? await movedGround(points, m => ({
    lon: interp(candidateLine.map(p => p.sourceM), candidateLine.map(p => p.lon), m), lat: interp(candidateLine.map(p => p.sourceM), candidateLine.map(p => p.lat), m),
  }), start, surveyedMrdem, g => toCanadaLambert(g.lon, g.lat)) : undefined;
  // Structures the NRN does not code (built after its edition), named in the stage file and
  // placed from the corridor survey's coordinates onto the candidate line.
  const corridorStructures = (leg.corridorStructures ?? []).map(name => {
    const item = corridor.structures.find(x => x.name === name);
    require(item?.geo, `Corridor structure not found: ${name}`);
    const at = g => {
      let best = Infinity, m;
      for (const p of points) { const d = geodesicDistance(p.lon, p.lat, g.lon, g.lat); if (d < best) { best = d; m = p.chainage; } }
      require(best < 80, `Corridor structure ${name} is ${best.toFixed(0)} m off the stage line`);
      return m;
    };
    const [from, to] = [at(item.geo.from), at(item.geo.to)].sort((x, y) => x - y);
    for (const p of points) if (p.chainage >= from && p.chainage <= to && p.structure === 'road') p.structure = item.kind === 'snowshed' ? 'tunnel' : item.kind;
    return { name, kind: item.kind, fromM: from, toM: to };
  });
  const tables = profileTables(profile, start, endM, corridorStructures.map(s => [s.fromM + start, s.toM + start]), { cleared: leg.clearStructures, groundShift });
  const structureProfiles = applyStructureProfiles(tables, leg.structureProfiles, interp);
  const surface = points.map(p => interp(tables.axis, tables.road, p.sourceM + start));
  const curves = verticalCurves(points.map(p => p.chainage), surface, leg.verticalSigmaM);
  require(curves.maxCorrection <= (survey ? 6 : 3) && curves.maxGrade <= .12001, `Excessive vertical adjustment ${JSON.stringify({ ...curves, heights: undefined })}`);
  points.forEach((p, i) => { p.height = curves.heights[i] - SURFACE_RISE_M; });

  // Origin at the middle of the leg halves the drift of "up" across the leg's one frame.
  const sourceLength = points.at(-1).chainage;
  const mid = points[points.findIndex(p => p.chainage >= sourceLength / 2)];
  const origin = { lon: mid.lon, lat: mid.lat, height: mid.height };
  const frame = new LocalFrame(origin);
  // Corridor items are placed by their own coordinates, projected onto this alignment.
  let local = points.map(p => frame.toLocal(p.lon, p.lat, p.height));
  let length = sourceLength;
  const surveyChainage = m => interp(points.map(p => p.sourceM), points.map(p => p.chainage), m);
  const project = geo => {
    if (survey) return { from: surveyChainage(geo.fromM), to: geo.toM >= points.at(-1).sourceM - .2 ? length : surveyChainage(geo.toM) };
    const at = g => {
      const [x, , z] = frame.toLocal(g.lon, g.lat, origin.height);
      let best = Infinity, chainage;
      for (let i = 0; i < local.length; i++) {
        const d = (local[i][0] - x) ** 2 + (local[i][2] - z) ** 2;
        if (d < best) { best = d; chainage = points[i].chainage; }
      }
      return Math.sqrt(best) < 80 ? chainage : undefined;
    };
    const from = at(geo.from), to = at(geo.to);
    if (from === undefined && to === undefined) return {};
    return { from: from ?? 0, to: to ?? length };
  };
  // Divided sections: follow the eastbound carriageway (see tools/hwy1/<stage>.json).
  let divided = dividedSpans(corridor, project), dividedShift;
  if (survey) require(!divided.length || leg.dividedCarriageway, `Stage ${legId} has divided sections but no dividedCarriageway settings`);
  else if (divided.length) {
    require(leg.dividedCarriageway, `Stage ${legId} has divided sections but no dividedCarriageway settings`);
    const inside = i => divided.some(([a, b]) => points[i].chainage >= a && points[i].chainage <= b);
    const lateral = await otherCarriagewayLaterals(frame, local, leg.dividedCarriageway, inside);
    const followed = followEastbound(points, divided, lateral, { taperM: leg.dividedCarriageway.taperM, length: sourceLength, unmatched: leg.dividedCarriageway.unmatched });
    divided = followed.spans;
    const moved = [...followed.shift].filter(s => s > 0);
    dividedShift = { stations: moved.length, meanM: moved.reduce((a, b) => a + b, 0) / Math.max(1, moved.length), maxM: Math.max(0, ...moved),
      ...(followed.kept.length ? { keptOnSourceLine: followed.kept } : {}) };
    local = points.map(p => frame.toLocal(p.lon, p.lat, p.height));
    length = points.at(-1).chainage;
  }
  const lanesAt = laneTable(corridor, project);
  for (const p of points) p.width = carriagewayWidthForLanes(lanesAt(p.chainage));
  taperWidths(points);
  // Round the source polyline's corners as the Hope corridor does. Where a rounded segment
  // would break the route validator's 0.5% chainage/geodesic tolerance, its corner stays as drawn.
  const original = points.map(p => ({ lon: p.lon, lat: p.lat }));
  const keep = new Set();
  let smoothing;
  for (let attempt = 0; attempt < 4; attempt++) {
    points.forEach((p, i) => { p.lon = original[i].lon; p.lat = original[i].lat; });
    smoothing = smoothCentreline(points, origin, { pinned: (_, i) => keep.has(i), ...(survey ? { maxReachM: 400 } : {}) });
    const bad = [];
    for (let i = 1; i < points.length; i++) {
      const d = points[i].chainage - points[i - 1].chainage, g = geodesicDistance(points[i - 1].lon, points[i - 1].lat, points[i].lon, points[i].lat);
      if (Math.abs(d - g) / g > .0045) bad.push(i);
    }
    if (!bad.length) break;
    require(attempt < 3, `Smoothing keeps breaking the chainage scale at ${bad.map(i => points[i].chainage.toFixed(0))}`);
    for (const i of bad) for (let k = Math.max(0, i - 8); k <= Math.min(points.length - 1, i + 8); k++) keep.add(k);
    smoothing.pinnedForScale = keep.size;
  }

  // Remaining stations where a mitred shoulder edge would fold back over a short segment.
  let folds = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const R = Math.PI / 180, h = (a, b) => Math.atan2((b.lon - a.lon) * Math.cos(a.lat * R), b.lat - a.lat);
    const half = Math.abs(Math.atan2(Math.sin(h(points[i], points[i + 1]) - h(points[i - 1], points[i])), Math.cos(h(points[i], points[i + 1]) - h(points[i - 1], points[i])))) / 2;
    const reach = (points[i].width / 2 + SHOULDER_EXTRA_M) * Math.tan(half);
    if (reach > Math.min(points[i].chainage - points[i - 1].chainage, points[i + 1].chainage - points[i].chainage)) folds++;
  }
  smoothing.foldingStations = folds;
  const route = {
    schemaVersion: 1, productionReady: false, collisionReady: false, roadSurfaceVerified: false,
    id: `hwy1-${legId}-dev-v1`, title: leg.title, fullRouteComplete: false, origin,
    nationalChainageOffsetMetres: start,
    points: points.map(p => ({ lon: p.lon, lat: p.lat, height: p.height, chainage: p.chainage, sourceId: p.sourceId, width: r6(p.width), structure: p.structure })),
    sourceIds: [...new Set(points.map(p => p.sourceId))],
    elevationStatus: 'Estimated WGS84 ellipsoidal road profile (ottawa-v2 refined candidates, structures bridged linearly). Collision and fitted surfaces unverified.',
    meshVertexJoinsFromM: 0, meshStationSpacingM: 12, undivided: true,
    ...(divided.length ? { dividedSpans: divided.map(([a, b]) => [r6(a), r6(b)]) } : {}),
  };
  const LIMITS = divided.length ? [...BASE_LIMITS, survey ? SURVEYED_DIVIDED_LIMIT : DIVIDED_LIMIT] : BASE_LIMITS;

  // --- Geometry: every vertex is placed geodetically, then expressed in its tile's frame. ---
  const n = points.length;
  const geoidAt = s => interp(tables.geoidAxis, tables.geoid, s + start);
  // Candidate chainage (relative to the start) to route chainage; they differ only where divided sections moved the line.
  const sourceAxis = points.map(p => p.sourceM), chainageAxis = points.map(p => p.chainage);
  const toChainage = divided.length || survey ? m => interp(sourceAxis, chainageAxis, m) : m => m;
  const centres = points.map(p => geodeticToEcef(p.lon, p.lat, p.height + SURFACE_RISE_M));
  const enu = points.map(p => {
    const sl = Math.sin(p.lon * RAD), cl = Math.cos(p.lon * RAD), sp = Math.sin(p.lat * RAD), cp = Math.cos(p.lat * RAD);
    return { e: [-sl, cl, 0], n: [-sp * cl, -sp * sl, cp], u: [cp * cl, cp * sl, sp] };
  });
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const headingTo = (i, j) => { const d = centres[j].map((v, k) => v - centres[i][k]); return Math.atan2(dot(d, enu[i].e), dot(d, enu[i].n)); };
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // Mitred right vector at each station (ECEF), scaled so offsets stay parallel to both legs.
  const right = points.map((_, i) => {
    const hin = i > 0 ? headingTo(i - 1, i) : headingTo(i, i + 1), hout = i < n - 1 ? headingTo(i, i + 1) : hin;
    const half = i > 0 && i < n - 1 ? wrap(hout - hin) / 2 : 0, b = hin + half, s = 1 / Math.cos(half);
    return enu[i].e.map((e, k) => (Math.cos(b) * e - Math.sin(b) * enu[i].n[k]) * s);
  });
  const offset = (i, d, drop = 0) => centres[i].map((c, k) => c + right[i][k] * d - enu[i].u[k] * drop);

  // Terrain reach per station and side: stop before the rays of neighbouring stations cross
  // (inside of curves) and halfway to any other part of the road (switchbacks, loops).
  const xz = centres.map(c => { const [x, , z] = frame.fromEcef(c); return [x, z]; });
  const cell = 120, grid = new Map();
  xz.forEach(([x, z], i) => { const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`; (grid.get(key) ?? grid.set(key, []).get(key)).push(i); });
  const nearest = (x, z) => {
    let best = Infinity, index = -1;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (const i of grid.get(`${cx + a},${cz + b}`) ?? []) {
      const d = (xz[i][0] - x) ** 2 + (xz[i][1] - z) ** 2;
      if (d < best) { best = d; index = i; }
    }
    return index;
  };
  const maxOffset = TERRAIN_OFFSETS_M.at(-1);
  const reach = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    const shoulder = points[i].width / 2 + SHOULDER_EXTRA_M;
    const [rx, , rz] = frame.fromEcef(offset(i, 1)).map((v, k) => v - frame.fromEcef(centres[i])[k]);
    for (const [side, sign] of [[0, -1], [1, 1]]) {
      let cap = maxOffset;
      for (let d = 10; d <= maxOffset + 1e-9; d += 10) {
        const j = nearest(xz[i][0] + sign * rx * (shoulder + d), xz[i][1] + sign * rz * (shoulder + d));
        if (j >= 0 && Math.abs(points[j].chainage - points[i].chainage) > 3 * (shoulder + d) + 60) { cap = Math.max(4, (d - 10) / 2 + 5); break; }
      }
      reach[side][i] = cap;
    }
  }
  // Rays may not cross: limit reach on the inside of each curve, then spread limits smoothly.
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n; i++) {
      const turn = wrap(headingTo(i - 1, i) - (i > 1 ? headingTo(i - 2, i - 1) : headingTo(i - 1, i)));
      if (Math.abs(turn) < 1e-6) continue;
      const radius = (points[i].chainage - points[i - 1].chainage) / Math.abs(turn);
      const side = turn > 0 ? 1 : 0, shoulder = points[i].width / 2 + SHOULDER_EXTRA_M;
      const cap = Math.max(4, .85 * radius - shoulder);
      for (const k of [i - 1, i]) reach[side][k] = Math.min(reach[side][k], cap);
    }
    for (const r of reach) {
      for (let i = 1; i < n; i++) r[i] = Math.min(r[i], r[i - 1] + 4);
      for (let i = n - 2; i >= 0; i--) r[i] = Math.min(r[i], r[i + 1] + 4);
    }
  }

  // Far terrain (opt-in per stage): its own reach, capped like the near reach (halfway to other
  // parts of the road, 0.85 of the radius inside curves) but allowed to grow back faster. Far
  // columns that do not fit collapse onto the last fitting column (the near reach where it is shorter).
  const farOffsets = leg.farTerrainM ?? [];
  const farReach = [new Float64Array(n), new Float64Array(n)];
  let farFolds = 0;
  if (farOffsets.length) {
    const farMax = farOffsets.at(-1);
    for (let i = 0; i < n; i++) {
      const shoulder = points[i].width / 2 + SHOULDER_EXTRA_M;
      const [rx, , rz] = frame.fromEcef(offset(i, 1)).map((v, k) => v - frame.fromEcef(centres[i])[k]);
      for (const [side, sign] of [[0, -1], [1, 1]]) {
        let cap = farMax;
        for (let d = maxOffset + FAR_STEP_M; d <= farMax + 1e-9; d += FAR_STEP_M) {
          const j = nearest(xz[i][0] + sign * rx * (shoulder + d), xz[i][1] + sign * rz * (shoulder + d));
          if (j >= 0 && Math.abs(points[j].chainage - points[i].chainage) > 3 * (shoulder + d) + 60) { cap = Math.max(maxOffset, (d - FAR_STEP_M) / 2); break; }
        }
        farReach[side][i] = cap;
      }
    }
    // Inside of curves, measured over 120 m so 12 m station noise does not cap it.
    for (let i = 10; i < n - 10; i++) {
      const turn = wrap(headingTo(i, i + 10) - headingTo(i - 10, i));
      if (Math.abs(turn) < 1e-6) continue;
      const radius = (points[i + 10].chainage - points[i - 10].chainage) / Math.abs(turn);
      const side = turn > 0 ? 1 : 0, shoulder = points[i].width / 2 + SHOULDER_EXTRA_M;
      const cap = Math.max(0, .85 * radius - shoulder);
      for (let k = i - 10; k <= i + 10; k++) farReach[side][k] = Math.min(farReach[side][k], cap);
    }
    for (const r of farReach) {
      for (let i = 1; i < n; i++) r[i] = Math.min(r[i], r[i - 1] + FAR_GROWTH_PER_STATION_M);
      for (let i = n - 2; i >= 0; i--) r[i] = Math.min(r[i], r[i + 1] + FAR_GROWTH_PER_STATION_M);
    }
  }
  if (process.env.TCR_DEBUG_FAR) { const st = r => { const a = [...r].sort((x, y) => x - y); return [.1, .25, .5, .75].map(q => Math.round(a[Math.floor(q * a.length)])); };
    console.error('near reach q', st(reach[0]), st(reach[1]), 'far reach q', st(farReach[0]), st(farReach[1])); }
  // Far rays leave along the right vector averaged over FAR_RAY_HALF_WINDOW stations either
  // side (about 1.2 km), so neighbouring far rays stay nearly parallel; then rows whose far
  // quads still fold (turn over against the near terrain) have their far reach cut back.
  const FAR_RAY_HALF_WINDOW = 50;
  const farRight = farOffsets.length ? points.map((_, i) => {
    const sum = [0, 0, 0];
    for (let k = Math.max(0, i - FAR_RAY_HALF_WINDOW); k <= Math.min(n - 1, i + FAR_RAY_HALF_WINDOW); k++) {
      const len = Math.hypot(...right[k]);
      for (let c = 0; c < 3; c++) sum[c] += right[k][c] / len;
    }
    // Keep it horizontal at this station: remove the local up component, then normalise.
    const up = dot(sum, enu[i].u), h = sum.map((v, c) => v - up * enu[i].u[c]), len = Math.hypot(...h);
    return h.map(v => v / len);
  }) : [];
  function farPoint(i, sign, d) { return centres[i].map((c, k) => c + farRight[i][k] * sign * d); }
  if (farOffsets.length) {
    const flat = (i, side, d) => { const [x, , z] = frame.fromEcef(farPoint(i, side ? 1 : -1, d)); return [x, z]; };
    const distances = (i, side) => {
      const shoulder = points[i].width / 2 + SHOULDER_EXTRA_M, last = maxOffset * Math.min(1, reach[side][i] / maxOffset);
      return [last, ...farOffsets.map(o => Math.min(o, Math.max(last, farReach[side][i])))].map(d => shoulder + d);
    };
    let cut = 0;
    for (let pass = 0; pass < 12; pass++) {
      let folded = 0;
      for (const side of [0, 1]) {
        const want = side ? -1 : 1; // sign of along x outward for an unfolded quad on this side
        for (let i = 0; i + 1 < n; i++) {
          const a = distances(i, side), b = distances(i + 1, side);
          let bad = false;
          for (let j = 0; j + 1 < a.length && !bad; j++) {
            if (a[j + 1] - a[j] < .5 && b[j + 1] - b[j] < .5) continue;
            const p0 = flat(i, side, a[j]), p1 = flat(i + 1, side, b[j]), q0 = flat(i, side, a[j + 1]);
            const cross = (p1[0] - p0[0]) * (q0[1] - p0[1]) - (p1[1] - p0[1]) * (q0[0] - p0[0]);
            if (cross * want < 0 && Math.abs(cross) > 1e-3) bad = true;
          }
          if (bad) { folded++; for (const k of [i, i + 1]) farReach[side][k] = Math.max(0, farReach[side][k] * .7 - 30); }
        }
        for (let i = 1; i < n; i++) farReach[side][i] = Math.min(farReach[side][i], farReach[side][i - 1] + FAR_GROWTH_PER_STATION_M);
        for (let i = n - 2; i >= 0; i--) farReach[side][i] = Math.min(farReach[side][i], farReach[side][i + 1] + FAR_GROWTH_PER_STATION_M);
      }
      cut += folded;
      if (!folded) break;
    }
    farFolds = cut;
  }
  // Ground: MRDEM (CGVD2013) plus the profile's geoid offset gives WGS84 ellipsoidal heights.
  const columns = TERRAIN_OFFSETS_M.length + farOffsets.length;
  const terrainGeo = [[], []];
  for (let i = 0; i < n; i++) {
    const shoulder = points[i].width / 2 + SHOULDER_EXTRA_M;
    for (const [side, sign] of [[0, -1], [1, 1]]) {
      const scale = Math.min(1, reach[side][i] / maxOffset);
      for (const o of TERRAIN_OFFSETS_M) terrainGeo[side].push(ecefToGeodetic(offset(i, sign * (shoulder + o * scale))));
      const last = maxOffset * scale;
      for (const o of farOffsets) terrainGeo[side].push(ecefToGeodetic(farPoint(i, sign, shoulder + Math.min(o, Math.max(last, farReach[side][i])))));
    }
  }
  const mrdem = surveyedMrdem ?? await Mrdem.open(cache);
  const lambert = g => toCanadaLambert(g.lon, g.lat);
  const filled = survey ? openGround(mrdem) : null;
  const keysFor = gs => gs.flatMap(g => { const [r, c] = mrdem.pixelAt(...lambert(g)); return [mrdem.tileOf(Math.floor(r), Math.floor(c)), mrdem.tileOf(Math.floor(r) + 1, Math.floor(c) + 1), mrdem.tileOf(Math.floor(r), Math.floor(c) + 1), mrdem.tileOf(Math.floor(r) + 1, Math.floor(c))]; });
  // Coarse whole-leg grid for the bootstrap terrain package (actor placement only).
  const xs = xz.map(p => p[0]), zs = xz.map(p => p[1]);
  const gridSpacing = 500, margin = 1000;
  const x0 = Math.min(...xs) - margin, z0 = Math.min(...zs) - margin;
  const gridColumns = Math.min(1024, Math.ceil((Math.max(...xs) + margin - x0) / gridSpacing) + 1);
  const gridRows = Math.min(1024, Math.ceil((Math.max(...zs) + margin - z0) / gridSpacing) + 1);
  const gridGeo = [];
  for (let r = 0; r < gridRows; r++) for (let c = 0; c < gridColumns; c++) gridGeo.push(ecefToGeodetic(frame.toEcef([x0 + c * gridSpacing, 0, z0 + r * gridSpacing])));
  const wantedKeys = [...new Set([...keysFor(terrainGeo[0]), ...keysFor(terrainGeo[1]), ...keysFor(points), ...keysFor(gridGeo)])];
  const keys = filled ? filled.present(wantedKeys) : wantedKeys;
  console.error(`MRDEM: ${keys.length} source tiles`);
  await mrdem.prefetch(keys);
  const groundOrtho = filled ? g => filled.sample(...lambert(g)) : g => mrdem.sample(...lambert(g));

  if (survey) {
    // The corridor data the runtime draws this section's road from travels with its route package.
    const gaps = thin(medianInBends(points, (survey.medianGaps ?? []).map(([m, gap]) => [m >= points[n - 1].sourceM - .2 ? length : surveyChainage(m), gap]).filter((g, i, all) => !i || g[0] > all[i - 1][0])), .2).map(([m, gap]) => [Math.round(m * 10) / 10, Math.round(gap * 100) / 100]);
    // Lowest natural ground 3 to 25 m beyond the verge on either side (our side only where divided).
    const drop = i => {
      const road = points[i].height + SURFACE_RISE_M, N = geoidAt(points[i].sourceM), two = !divided.some(([a, b]) => points[i].chainage >= a && points[i].chainage <= b);
      let worst = -Infinity;
      for (const side of two ? [0, 1] : [1]) for (const j of [1, 2, 3, 4]) worst = Math.max(worst, road - groundOrtho(terrainGeo[side][i * columns + j]) - N);
      return worst;
    };
    route.corridor = { schema: 'tcr-section-corridor/1', source: leg.corridor, medianGaps: divided.length ? gaps : [], roadsideSections: openRoadsides(points, drop),
      dividedTraffic: true, groundReachM: farOffsets.length ? 5000 : 820,
      ...(structureProfiles.length ? { ownProfiles: structureProfiles.map(s => ({ name: s.name, fromM: Math.round(toChainage(s.fromM - start) * 10) / 10, toM: Math.round(toChainage(s.toM - start) * 10) / 10 })) } : {}) };
  }
  const routeRaw = encode(route), routeSha = sha(routeRaw);

  for (let i = 0; i < n; i++) {
    const shoulderEdgeHeight = points[i].height + SURFACE_RISE_M - SHOULDER_DROP_M;
    const N = geoidAt(points[i].sourceM);
    for (const side of [0, 1]) {
      for (let j = 0; j < columns; j++) {
        const g = terrainGeo[side][i * columns + j];
        let h = groundOrtho(g) + N;
        // The shoulder-edge column never rises above the pavement (cuts); fills keep the ground.
        if (j === 0) h = Math.min(h, shoulderEdgeHeight - TERRAIN_BELOW_SHOULDER_M);
        if (points[i].structure === 'tunnel' && j <= 1) {
          // Over a tunnel the hillside stays closed: both sides meet above the centreline at
          // the ground there, at least TUNNEL_COVER_M above the pavement (src/world/tunnel-lining.ts).
          const roof = points[i].height + SURFACE_RISE_M + TUNNEL_COVER_M;
          // With tunnelPortals 'beside-road' (stage file), the portal rows keep their shoulder-edge
          // column, so the closed hillside starts one station inside: otherwise the faces between
          // the last open row and the first tunnel row ramp up across the pavement in front of
          // the portal (short snowsheds and wildlife-overpass underpasses).
          const portalRow = leg.tunnelPortals === 'beside-road' && (points[i - 1]?.structure !== 'tunnel' || points[i + 1]?.structure !== 'tunnel');
          if (j === 0 && !portalRow) { g.lon = points[i].lon; g.lat = points[i].lat; h = Math.max(roof, groundOrtho(points[i]) + N); } else h = Math.max(h, roof);
        }
        g.height = h;
      }
    }
  }
  const waterLevel = Math.min(...points.map(p => frame.toLocal(p.lon, p.lat, p.height)[1])) - 250;
  const gridPositions = [];
  for (let k = 0; k < gridGeo.length; k++) {
    const g = gridGeo[k], [gx, , gz] = frame.toLocal(g.lon, g.lat, 0);
    let best = Infinity, s = 0; // the geoid varies slowly: nearest of every 50th station is enough
    for (let i = 0; i < n; i += 50) { const d = (xz[i][0] - gx) ** 2 + (xz[i][1] - gz) ** 2; if (d < best) { best = d; s = points[i].sourceM; } }
    const h = groundOrtho(g) + geoidAt(s);
    gridPositions.push(...frame.toLocal(g.lon, g.lat, h).map(r6));
  }
  const terrainPackage = { schemaVersion: 1, id: `hwy1-${legId}-development`, sourceId: 'nrcan-mrdem-30-dtm', origin,
    nativeResolutionMetres: 30, renderGridSpacingMetres: [gridSpacing, gridSpacing], heightDatum: 'WGS84 ellipsoidal',
    rows: gridRows, columns: gridColumns, positions: gridPositions, waterLevelLocal: waterLevel };
  const terrainRaw = encode(terrainPackage), terrainSha = sha(terrainRaw);

  // --- Tiles ---
  const stops = [0];
  for (let s = TILE_M; s < length - 600; s += TILE_M) stops.push(points.findIndex(p => p.chainage >= s));
  stops.push(n - 1);
  const sampleAt = s => {
    // Same interpolation as WorldRoute.sample, so the runtime finds the mesh origin exactly.
    let low = 0, high = n - 1;
    while (high - low > 1) { const m = (low + high) >>> 1; if (points[m].chainage <= s) low = m; else high = m; }
    const a = points[low], b = points[high], t = (s - a.chainage) / (b.chainage - a.chainage);
    const l = (x, y) => x + (y - x) * t;
    return { lon: l(a.lon, b.lon), lat: l(a.lat, b.lat), height: l(a.height, b.height) };
  };
  const common = { schemaVersion: 1, pilotMeshSchema: 2, fullRouteComplete: false, productionReady: false,
    candidateContentSha256: CANDIDATE_SHA, maximumGeometrySpacingMetres: 12 };
  const tilesDir = join(output, 'stream-pilot');
  await rm(output, { recursive: true, force: true });
  await mkdir(tilesDir, { recursive: true });
  const descriptors = [];
  const routeUv = ecef => { const [x, , z] = frame.fromEcef(ecef); return [x, z]; };
  for (let t = 0; t + 1 < stops.length; t++) {
    const a = stops[t], b = stops[t + 1], rows = b - a + 1;
    const tileOrigin = sampleAt((points[a].chainage + points[b].chainage) / 2);
    const tileFrame = new LocalFrame(tileOrigin);
    const put = ecef => tileFrame.fromEcef(ecef).map(r6);
    const road = [], shoulder = [], roadUv = [], shoulderUv = [];
    for (let i = a; i <= b; i++) {
      const w = points[i].width / 2;
      road.push(...put(offset(i, -w)), ...put(offset(i, w)));
      const sl = offset(i, -w - SHOULDER_EXTRA_M, SHOULDER_DROP_M), sr = offset(i, w + SHOULDER_EXTRA_M, SHOULDER_DROP_M);
      shoulder.push(...put(sl), ...put(sr));
      roadUv.push(0, r6(points[i].chainage / 3), r6(points[i].width / 3), r6(points[i].chainage / 3));
      shoulderUv.push(...routeUv(sl).map(r6), ...routeUv(sr).map(r6));
    }
    const strip = regularTriangles(rows, 2);
    const terrain = [], terrainIndex = [], terrainUv = [];
    for (const side of [0, 1]) {
      const base = terrain.length / 3;
      for (let i = a; i <= b; i++) {
        for (let jj = 0; jj < columns; jj++) {
          const j = side === 0 ? columns - 1 - jj : jj; // left grid runs from far left to the shoulder
          const g = terrainGeo[side][i * columns + j], e = geodeticToEcef(g.lon, g.lat, g.height);
          terrain.push(...put(e));
          terrainUv.push(...routeUv(e).map(v => r6(v / 600)));
        }
      }
      for (const index of regularTriangles(rows, columns)) terrainIndex.push(index + base);
    }
    const samples = [], tileSections = [];
    for (let i = a; i <= b; i++) {
      const p = points[i], N = geoidAt(p.sourceM), ortho = groundOrtho(p);
      samples.push([p.lon, p.lat, p.chainage, r6(ortho), r6(ortho + N), p.height + SURFACE_RISE_M]);
    }
    for (const s of sections) {
      const from = Math.max(toChainage(s.startChainage - start), points[a].chainage), to = Math.min(toChainage(s.endChainage - start), points[b].chainage);
      if (to > from) tileSections.push({ ...s, startChainage: from, endChainage: to });
    }
    delete tileSections[0]?.startVertex;
    for (const s of tileSections) { delete s.startVertex; delete s.endVertex; }
    const id = `hwy1-${legId}-${String(t).padStart(3, '0')}`;
    const raw = encode({ ...common, kind: 'development-national-world-tile', id, collisionReady: false, roadSurfaceReady: false,
      startChainage: points[a].chainage, endChainage: points[b].chainage,
      coordinateReferenceSystem: 'EPSG:4979 sample references; each mesh uses its own east/up/north frame',
      heightDatum: 'WGS84 ellipsoidal estimated road profile, not surveyed',
      sampleFields: ['longitude', 'latitude', 'canonicalChainageMetres', 'groundCGVD2013Metres', 'groundWGS84EllipsoidalMetres', 'roadSurfaceWGS84EllipsoidalMetres'],
      samples, sourceSections: tileSections, blockers: [], pilotMeshOrigin: tileOrigin,
      pilotSurfaces: [
        { kind: 'road', positions: road, indices: strip, uvs: roadUv },
        { kind: 'terrain', positions: terrain, indices: terrainIndex, uvs: terrainUv },
        { kind: 'shoulder', positions: shoulder, indices: strip, uvs: shoulderUv },
      ],
      pilotRoadEdges: { start: road.slice(0, 6), end: road.slice(-6) },
      pilotShoulderEdges: { start: shoulder.slice(0, 6), end: shoulder.slice(-6) },
      laneEvidence: tileSections.map(s => ({ sourceId: s.sourceId, startChainage: s.startChainage, endChainage: s.endChainage, laneCount: s.sourceLaneCount, direction: s.direction ?? 'Unknown', permitStatus: 'unverified' })),
      measuredSourceIds: route.sourceIds, estimates: LIMITS });
    const zipped = gzipSync(raw, { level: 6 }), digest = sha(zipped);
    await writeFile(join(tilesDir, `tile-${digest}.bin`), zipped);
    descriptors.push({ id, startChainage: points[a].chainage, endChainage: points[b].chainage, sampleCount: samples.length,
      sourceSectionCount: tileSections.length, productionReady: false, collisionReady: false,
      path: `world/stream-pilot/tile-${digest}.bin`, sha256: digest, bytes: zipped.length,
      contentSha256: sha(raw), contentBytes: raw.length, encoding: 'gzip' });
  }
  const attribution = survey ? surveyedAttribution(sections) : [
    'Adapted from Statistics Canada, National Road Network, British Columbia edition 14.0. This does not constitute an endorsement by Statistics Canada of this product.',
    'Contains information licensed under the Open Government Licence – Canada.',
    'Natural Resources Canada, CanElevation MRDEM 30 m DTM. In part produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.',
    'CGG2013a geoid (Natural Resources Canada) via the ottawa-v2 road profile, under the Open Government Licence – Canada.',
  ];
  const pilotManifest = { ...common, kind: 'development-national-world-manifest', publicRuntimeManifest: false,
    canonicalLengthMetres: length, nationalChainageOffsetMetres: start, pilotRouteSha256: routeSha, pilotTerrainSha256: terrainSha,
    tileCount: descriptors.length, pilotRoadObservationsSha256: sha(await readFile(PROFILE)),
    totalPackageBytes: descriptors.reduce((s, d) => s + d.bytes, 0), tiles: descriptors,
    generatedMeshMetres: length, collisionVerifiedMetres: 0, continuouslyPlayableMetres: 0, attribution, knownLimitations: LIMITS };
  await writeFile(join(tilesDir, 'manifest.json'), encode(pilotManifest));
  await writeFile(join(output, `route-${routeSha.slice(0, 16)}.json`), routeRaw);
  await writeFile(join(output, `terrain-${terrainSha.slice(0, 16)}.json`), terrainRaw);
  const world = { schemaVersion: 1, id: route.id, title: leg.title, fullRouteComplete: false, totalLength: length,
    coverage: leg.title, attribution, knownLimitations: LIMITS,
    terrain: { url: `/world/terrain-${terrainSha.slice(0, 16)}.json`, sha256: terrainSha, bytes: terrainRaw.length },
    route: { id: route.id, startChainage: 0, endChainage: length, bytes: routeRaw.length, sha256: routeSha, url: `/world/route-${routeSha.slice(0, 16)}.json` } };
  await writeFile(join(output, 'route-manifest.json'), encode(world));
  const report = { leg: legId, place: leg.place, routeId: route.id, lengthM: length, candidateStartM: start, candidateEndM: endM,
    ...(divided.length ? { dividedSpans: route.dividedSpans, dividedShift } : {}),
    ...(corridorStructures.length ? { corridorStructures } : {}),
    ...(survey ? { eastboundLine: eastbound, jogs, corners, structureProfiles, filledGround: filled.stats, openRoadsideM: Math.round(route.corridor.roadsideSections.reduce((sum, s) => sum + s.toM - s.fromM, 0)) } : {}),
    ...(farOffsets.length ? { farTerrain: { offsetsM: farOffsets, rowsCutForFolds: farFolds } } : {}),
    stations: n, tiles: descriptors.length, tileBytes: pilotManifest.totalPackageBytes, routeBytes: routeRaw.length,
    verticalCurves: { maxCorrection: curves.maxCorrection, maxGrade: curves.maxGrade }, profileCleaning: tables.cleaning, smoothing,
    mrdemSourceTiles: [...mrdem.ledger.values()].sort((x, y) => x.row - y.row || x.column - y.column),
    worldSha256: sha(encode(world)), streamSha256: sha(encode(pilotManifest)) };
  await writeFile(join(output, '..', 'report.json'), encode(report));
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await buildLeg(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify({ ...report, mrdemSourceTiles: report.mrdemSourceTiles.length }, null, 1));
}

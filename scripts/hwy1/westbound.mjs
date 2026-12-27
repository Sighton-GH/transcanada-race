/* global structuredClone */
// © OpenStreetMap contributors, ODbL 1.0. Compile the westbound carriageway of
// every divided stretch offline. A station is a cut normal to the driven (eased)
// eastbound road. See docs/WESTBOUND.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { HIGHWAY_1_LEGS } from '../../src/race/generated/highway-1-legs.ts';
import { packColumn, packRuns } from '../../src/world/packed-rows.ts';
import { packageGround } from './ground.mjs';

const bundled = await build({
  entryPoints: ['src/world/route.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node24',
});
const { WorldRoute, easeCorridor, prepareHopeCorridor } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64')
);
const HOPE = 'nrn-bc-hope-offline-v1';
/** Metres between cuts. */
const STEP = 10;
/** The start line at Horseshoe Bay and the finish at Hope keep their own checked geometry. */
const HOPE_LIMITS = [2000, 169600];
/** src/world/route.ts has the same number. */
const MEDIAN_OPENING_M = 100;
/** Farthest and shortest a paired stretch may be, and the longest hole the map may leave in one. */
const REACH = 200,
  SHORTEST = 500,
  HOLE = 100;

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const is1 = (tags) =>
  ['motorway', 'trunk', 'primary'].includes(tags.highway) &&
  (tags.ref ?? '').split(/[;,/]/).some((ref) => /^(TCH |BC |AB )?1$/.test(ref.trim()));
const ways = JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz'))).ways.filter(
  ({ tags }) => is1(tags) && (tags.oneway === 'yes' || tags.highway === 'motorway'),
);

function smooth(values, sigma) {
  const n = Math.ceil((sigma * 3) / STEP);
  return values.map((_, i) => {
    let sum = 0,
      w = 0;
    for (let j = Math.max(0, i - n); j <= Math.min(values.length - 1, i + n); j++) {
      const k = Math.exp(-0.5 * (((i - j) * STEP) / sigma) ** 2);
      sum += k * values[j];
      w += k;
    }
    return sum / w;
  });
}

/** Directed one-way Highway 1 segments near a route, in its own frame, by 200 m cell. */
function segmentsOf(route) {
  const cells = new Map();
  let west = Infinity,
    east = -Infinity;
  for (const p of route.data.points) {
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
  }
  for (const { tags, points, id } of ways) {
    if (!points.some(([, lon]) => lon > west - 0.02 && lon < east + 0.02)) continue;
    const line = points.map(([lat, lon, height]) => ({ ...route.frame.toLocal({ lat, lon, height }), lat, lon, height }));
    const structure = tags.bridge === 'yes' ? 1 : tags.tunnel && tags.tunnel !== 'no' ? 2 : 0;
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1],
        b = line[j],
        s = { a, b, dx: b.x - a.x, dz: b.z - a.z, structure, id };
      for (let u = Math.floor(Math.min(a.x, b.x) / 200); u <= Math.max(a.x, b.x) / 200; u++)
        for (let v = Math.floor(Math.min(a.z, b.z) / 200); v <= Math.max(a.z, b.z) / 200; v++) {
          const key = u * 100000 + v;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(s);
        }
    }
  }
  return (p) => {
    const found = new Set(),
      u = Math.floor(p.x / 200),
      v = Math.floor(p.z / 200);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const s of cells.get((u + i) * 100000 + v + j) ?? []) found.add(s);
    return found;
  };
}

/** Both mapped directions where the normal of a station cuts them: the nearest of each. */
function cut(route, near, s) {
  const p = route.sample(s),
    before = route.sample(Math.max(0, s - 8)),
    after = route.sample(Math.min(route.length, s + 8));
  const h = Math.atan2(after.x - before.x, after.z - before.z),
    nx = Math.cos(h),
    nz = -Math.sin(h);
  let east, west;
  for (const { a, b, dx, dz, structure, id } of near(p)) {
    const x = a.x - p.x,
      z = a.z - p.z,
      along = dz * nx - dx * nz;
    if (!along || Math.abs(along) < 0.7 * Math.hypot(dx, dz)) continue;
    const t = (x * nz - z * nx) / along;
    if (t < 0 || t > 1) continue;
    const d = -((x + dx * t) * nx + (z + dz * t) * nz);
    const here = { d, structure, id, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, height: a.height + (b.height - a.height) * t };
    if (along < 0 && d > 0 && d < REACH && (!west || west.d > d)) west = here;
    if (along > 0 && Math.abs(d) < 20 && (!east || Math.abs(d) < Math.abs(east.d))) east = here;
  }
  return { p, east, west };
}

/** The stretches where both directions are mapped as separate roads, within one divided span. */
function runs(route, near, from, to) {
  const list = [];
  let run;
  for (let s = Math.ceil(from / STEP) * STEP; s <= to; s += STEP) {
    const c = cut(route, near, s);
    if (!c.west || !c.east) continue;
    // A jump to another line (a frontage road, a crossing) starts a new stretch.
    if (!run || s - run.at(-1).s > HOLE || Math.abs(c.west.d - run.at(-1).west.d) > 12 + (s - run.at(-1).s) * 0.6)
      list.push((run = []));
    // Bridge a short hole on a straight line between its ends.
    for (let k = run.length ? run.at(-1).s + STEP : s; k < s; k += STEP) {
      const a = run.at(-1),
        t = STEP / (s - a.s),
        mix = (x, y) => x + (y - x) * t;
      run.push({ s: k, p: route.sample(k), east: { ...a.east, d: mix(a.east.d, c.east.d), lat: mix(a.east.lat, c.east.lat), lon: mix(a.east.lon, c.east.lon), height: mix(a.east.height, c.east.height) },
        west: { ...a.west, d: mix(a.west.d, c.west.d), lat: mix(a.west.lat, c.west.lat), lon: mix(a.west.lon, c.west.lon), height: mix(a.west.height, c.west.height) } });
    }
    run.push({ s, ...c });
  }
  return list.filter((r) => r.at(-1).s - r[0].s >= SHORTEST);
}

/** How much higher the westbound road lies than the eastbound one, cut by cut.
 * - From Vancouver to Hope the package itself was surveyed along the westbound carriageway: its own heights.
 * - Where the two are far apart, from the package's own 30 m ground (MRDEM), which the drawn land is made of.
 * - Beside each other, what that ground and the map extract's terrain both show, the smaller of the two: either
 *   alone lets the slope the road is cut into leak across the median. Where they disagree, level.
 * Decks and bores say nothing about the land and are bridged from their approaches. Limited by the width of the
 * median, and its change to 2 cm a metre. */
function lifts(route, ground, samples, gaps, old) {
  const raw = samples.map(({ s, p, east, west }) => {
    if (old) {
      const at = route.frame.toLocal({ lat: west.lat, lon: west.lon, height: p.height }),
        there = old.project(at.x, at.z, s, 500);
      if (Math.abs(there.lateral) < 6) return there.sample.height - p.height;
    }
    if (p.structure !== 'road' || east.structure || west.structure) return NaN;
    // Beside the eastbound road rather than under it, where the package's ground is cut away: the
    // westbound road then stands as high over its land as the eastbound one does.
    const beside = (m) => ground.at(p.lat + ((west.lat - p.lat) * m) / west.d, p.lon + ((west.lon - p.lon) * m) / west.d);
    const there = ground.at(west.lat, west.lon),
      left = beside(18),
      right = beside(-18);
    if (there === undefined || left === undefined || right === undefined) return NaN;
    const land = there - (left + right) / 2,
      map = west.height - east.height;
    if (west.d > 60) return land;
    return land * map <= 0 ? 0 : Math.sign(land) * Math.min(Math.abs(land), Math.abs(map));
  });
  const held = raw.map((v, i) => (raw.slice(Math.max(0, i - 5), i + 6).every(Number.isFinite) ? v : NaN));
  let last = held.find(Number.isFinite) ?? 0;
  for (let i = 0; i < held.length; i++) {
    if (Number.isFinite(held[i])) {
      last = held[i];
      continue;
    }
    let j = i;
    while (j < held.length && !Number.isFinite(held[j])) j++;
    const next = j < held.length ? held[j] : last;
    for (let k = i; k < j; k++) held[k] = last + ((next - last) * (k - i + 1)) / (j - i + 1);
    i = j - 1;
  }
  const calm = smooth(held, 65);
  // Under a shared roof both roads meet the portals at one level.
  const lift = samples.map((_, i) => {
    const covered = samples
      .slice(Math.max(0, i - 8), i + 9)
      .some((x) => x.p.structure === 'tunnel' || x.west.structure === 2 || x.east.structure === 2);
    const limit = covered ? 0 : Math.min(20, Math.max(0, (gaps[i] - 13) * 0.2));
    return Math.max(-limit, Math.min(limit, calm[i]));
  });
  for (const direction of [1, -1])
    for (let i = direction === 1 ? 1 : lift.length - 2; i >= 0 && i < lift.length; i += direction) {
      const sign = Math.sign(lift[i]),
        prior = sign * lift[i - direction];
      lift[i] = sign * Math.min(prior < 0 ? STEP * 0.01 : prior + STEP * 0.02, Math.abs(lift[i]));
    }
  return smooth(lift, 25);
}

/** Independent way boundaries of the bridges and tunnels on each side, to the metre between two cuts. */
function spans(samples, side, cutAt) {
  const list = [],
    length = (samples.length - 1) * STEP;
  /** Where way `id` begins on this side, between cut i - 1 and cut i. */
  const begins = (i, id) => {
    for (let m = 1; m < STEP; m++) if (cutAt(samples[i - 1].s + m)[side]?.id === id) return (i - 1) * STEP + m;
    return i * STEP;
  };
  for (let i = 0; i < samples.length; i++) {
    const { id, structure } = samples[i][side];
    if (!structure) continue;
    let j = i;
    while (j + 1 < samples.length && samples[j + 1][side].id === id) j++;
    const from = i ? begins(i, id) : 0,
      to = j + 1 < samples.length ? begins(j + 1, samples[j + 1][side].id) : length;
    list.push({ from, to, way: id, kind: structure === 2 ? 'tunnel' : 'bridge' });
    i = j;
  }
  return list;
}

const table = {};
for (const leg of json('tools/legs/highway-1-legs.json').legs) {
  const { routeId } = leg,
    { joinOffsetM } = HIGHWAY_1_LEGS.legs.find((l) => l.routeId === routeId);
  const read = (url) => json(leg.world + '/' + url.split('/').pop());
  const data = read(read('route-manifest.json').route.url);
  let old;
  if (routeId === HOPE) {
    const before = globalThis.structuredClone(data);
    prepareHopeCorridor(before, false);
    easeCorridor(before);
    old = new WorldRoute(before);
    prepareHopeCorridor(data);
  }
  easeCorridor(data);
  const route = new WorldRoute(data),
    near = segmentsOf(route);
  // Where a two-way road opens into a divided one, the median grows from nothing first (WorldRoute.dividedShare).
  const divided =
    routeId === HOPE
      ? [HOPE_LIMITS]
      : (data.dividedSpans ?? []).map(([a, b]) => [a < 1 ? a : a + MEDIAN_OPENING_M, b > route.length - 1 ? b : b - MEDIAN_OPENING_M]);
  let ground;
  const list = [];
  for (const [from, to] of divided) {
    let covered = 0;
    for (const samples of runs(route, near, from, to)) {
      ground ??= packageGround(leg.world, data.origin);
      const gaps = smooth(
        samples.map((x) => x.west.d),
        15,
      );
      const fitted = lifts(route, ground, samples, gaps, old);
      const first = samples[0].s,
        last = samples.at(-1).s,
        cm = (v) => Math.round(v * 100);
      covered += last - first;
      const km = (s) => ((joinOffsetM + s) / 1000).toFixed(2);
      console.log(
        `${leg.id} km ${km(first)}–${km(last)}: ${new Set(samples.map((x) => x.west.id)).size} ways, apart ${Math.min(...gaps).toFixed(1)} to ${Math.max(...gaps).toFixed(1)} m, height ${Math.min(...fitted).toFixed(1)} to ${Math.max(...fitted).toFixed(1)} m`,
      );
      list.push({
        first,
        last,
        apart: packColumn(gaps.map(cm), 2),
        lift: packColumn(fitted.map(cm), 2),
        structure: packRuns(samples.map((x) => x.west.structure)),
        width: packColumn(
          samples.map((x) => cm(x.p.width)),
          1,
        ),
        east: spans(samples, 'east', (s) => cut(route, near, s)),
        west: spans(samples, 'west', (s) => cut(route, near, s)),
      });
    }
    if (covered < to - from - 200)
      console.log(`  ${leg.id}: ${((to - from - covered) / 1000).toFixed(1)} km of ${(from / 1000).toFixed(1)}–${(to / 1000).toFixed(1)} keep the mirrored road`);
  }
  if (list.length) table[routeId] = list;
}
const path = 'src/world/generated/westbound.ts';
const content = `// scripts/hwy1/westbound.mjs · © OpenStreetMap contributors (ODbL 1.0)
import { unpackColumn, unpackRuns } from '../packed-rows.ts';
interface Span { from: number; to: number; way: number; kind: string }
interface Packed { first: number; last: number; apart: string; lift: string; structure: [number, number][]; width: string; east: Span[]; west: Span[] }
/** One stretch with a westbound road of its own. The columns hold one number a cut, WEST_STEP_M apart from \`first\`: centre to centre and height difference in cm, 1 bridge or 2 tunnel, eastbound width in cm. */
export interface WestStretch { readonly first: number; readonly last: number; readonly apart: number[]; readonly lift: number[]; readonly structure: number[]; readonly width: number[]; readonly east: readonly Span[]; readonly west: readonly Span[] }
export const WEST_STEP_M = ${STEP};
const later = <T>(make: () => T) => { let value: T | undefined; return () => value ??= make(); };
const stretch = (p: Packed): WestStretch => {
  const apart = later(() => unpackColumn(p.apart, 2)), lift = later(() => unpackColumn(p.lift, 2)), structure = later(() => unpackRuns(p.structure)), width = later(() => unpackColumn(p.width, 1));
  return { first: p.first, last: p.last, east: p.east, west: p.west, get apart() { return apart(); }, get lift() { return lift(); }, get structure() { return structure(); }, get width() { return width(); } };
};
export const WEST: Record<string, readonly WestStretch[]> = Object.fromEntries(Object.entries(JSON.parse('${JSON.stringify(table)}') as Record<string, Packed[]>).map(([id, list]) => [id, list.map(stretch)]));
`;
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== content) throw Error('Rebuild ' + path);
} else writeFileSync(path, content);

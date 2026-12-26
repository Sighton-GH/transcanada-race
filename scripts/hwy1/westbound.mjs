// © OpenStreetMap contributors, ODbL 1.0. Compile the Bow Valley pilot
// offline. A station is a cut normal to the driven (eased) eastbound road.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { HIGHWAY_1_LEGS } from '../../src/race/generated/highway-1-legs.ts';

const result = await build({
  entryPoints: ['src/world/route.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node24',
});
const { WorldRoute, easeCorridor } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
);
const { routeId, joinOffsetM } = HIGHWAY_1_LEGS.legs.find((l) => l.id === 'golden-banff');
const root = 'assets/geodata/hwy1-golden-banff/world/';
const read = (path) => JSON.parse(readFileSync(root + path));
const data = read(read('route-manifest.json').route.url.split('/').pop());
easeCorridor(data);
const route = new WorldRoute(data);
const first = 882000 - joinOffsetM,
  last = 935000 - joinOffsetM,
  step = 10;
const ways = JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz'))).ways;
const segments = [];
for (const { tags, points, id } of ways) {
  if (!['motorway', 'trunk'].includes(tags.highway) || tags.oneway !== 'yes' || !tags.ref?.split(';').includes('1'))
    continue;
  if (!points.some(([lat, lon]) => lat > 51.12 && lat < 51.49 && lon > -116.25 && lon < -115.55)) continue;
  const line = points.map(([lat, lon, height]) => ({ ...route.frame.toLocal({ lat, lon, height }), height }));
  const structure = tags.bridge === 'yes' ? 1 : tags.tunnel === 'yes' ? 2 : 0;
  for (let j = 1; j < line.length; j++) {
    const a = line[j - 1],
      b = line[j];
    segments.push({ a, dx: b.x - a.x, dz: b.z - a.z, dh: b.height - a.height, structure, id });
  }
}
const samples = [];
const ids = new Set();
for (let s = first; s <= last + 0.01; s += step) {
  const p = route.sample(s),
    before = route.sample(s - 8),
    after = route.sample(s + 8);
  const h = Math.atan2(after.x - before.x, after.z - before.z),
    nx = Math.cos(h),
    nz = -Math.sin(h);
  let east, west;
  for (const { a, dx, dz, dh, structure, id } of segments) {
    const x = a.x - p.x,
      z = a.z - p.z;
    if (Math.abs(x) > 400 || Math.abs(z) > 400) continue;
    const along = dz * nx - dx * nz;
    if (Math.abs(along) < 0.7 * Math.hypot(dx, dz) || !along) continue;
    const t = (x * nz - z * nx) / along;
    if (t < 0 || t > 1) continue;
    const d = -((x + dx * t) * nx + (z + dz * t) * nz);
    if (along < 0 && d > 0 && (!west || west.d > d)) west = { d, height: a.height + t * dh, structure, id };
    if (along > 0 && (!east || Math.abs(d) < Math.abs(east.d))) east = { d, height: a.height + t * dh, structure, id };
  }
  if (!west || !east || west.d > 180 || Math.abs(east.d) > 20)
    throw Error('No paired Highway 1 lines at ' + (s + joinOffsetM));
  ids.add(west.id);
  samples.push({
    d: west.d,
    diff: west.height - east.height,
    width: p.width,
    covered: p.structure === 'tunnel' || west.structure === 2 || east.structure === 2,
    east, west,
    structure: west.structure,
  });
}
function smooth(values, sigma) {
  const n = Math.ceil((sigma * 3) / step);
  return values.map((_, i) => {
    let sum = 0,
      w = 0;
    for (let j = Math.max(0, i - n); j <= Math.min(values.length - 1, i + n); j++) {
      const k = Math.exp(-0.5 * (((i - j) * step) / sigma) ** 2);
      sum += k * values[j];
      w += k;
    }
    return sum / w;
  });
}
// The extract's heights are terrain. Their paired difference removes the
// shared vertical datum. Reject short spikes (crossings) and limit the
// height change across a narrow median before rounding vertical curves.
const gaps = smooth(
  samples.map((p) => p.d),
  15,
);
const diffs = smooth(
  samples.map((p) => Math.max(-12, Math.min(12, p.diff))),
  65,
);
// At the covered crossings the game's common soffit requires both
// carriageways to meet the portals at one level. Bound the differential
// grade at 2%, sweeping in both directions to include both approaches.
const lift = samples.map((p, i) => {
  const limit = samples.slice(Math.max(0, i - 8), i + 9).some((x) => x.covered)
    ? 0
    : Math.min(9, Math.max(0, (gaps[i] - 13) * 0.2));
  return Math.max(-limit, Math.min(limit, diffs[i]));
});
for (const direction of [1, -1]) {
  for (let i = direction === 1 ? 1 : lift.length - 2; i >= 0 && i < lift.length; i += direction) {
    const sign = Math.sign(lift[i]);
    const prior = sign * lift[i - direction];
    const bound = prior < 0 ? step * 0.01 : prior + step * 0.02;
    lift[i] = sign * Math.min(bound, Math.abs(lift[i]));
  }
}
const fitted = smooth(lift, 25);
const values = samples.flatMap((p, i) => [
  Math.round(gaps[i] * 100),
  Math.round(fitted[i] * 100),
  p.structure,
  Math.round(p.width * 100),
]);
// Independent way boundaries. Keep even crossings without a shared
// structure in the original package. Limits fall halfway between cuts.
function spans(side) {
  const list = [];
  for (const [i, sample] of samples.entries()) {
    const { id, structure } = sample[side];
    if (!structure) continue;
    const from = Math.max(0, i * step - step / 2);
    const to = Math.min(last - first, i * step + step / 2);
    const prior = list.at(-1);
    if (prior && prior.way === id && prior.to === from) prior.to = to;
    else list.push({ from, to, way: id, kind: structure === 2 ? 'tunnel' : 'bridge' });
  }
  return list;
}
const path = 'src/world/generated/westbound.ts';
const content =
  '// scripts/hwy1/westbound.mjs · © OpenStreetMap contributors (ODbL 1.0)\n' +
  'export const WEST = ' +
  JSON.stringify({ routeId, first, last, step, values, east: spans('east'), west: spans('west') }) +
  ';\n';
console.log(
  'Westbound',
  samples.length,
  'cuts across',
  ids.size,
  'ways, separation',
  Math.min(...gaps),
  Math.max(...gaps),
  'm, height difference',
  Math.min(...fitted),
  Math.max(...fitted),
  'm',
);
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== content) throw Error('Rebuild ' + path);
} else writeFileSync(path, content);

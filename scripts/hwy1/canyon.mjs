// OSM eastbound ways between Golden and the first common tangent beyond Park Bridge.
// Compile offline so the road extract never has to be downloaded by the player.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { geodesicDistance as distance } from '../../src/world/geodesy.ts';
import { verticalCurves } from './build-leg.mjs';

const root = 'assets/geodata/hwy1-golden-banff/world/';
const read = (path) => JSON.parse(readFileSync(root + path));
const { points } = read(read('route-manifest.json').route.url.split('/').pop());
const { ways } = JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz')));
const ids = [
  159417411, 1025422523, 1025422522, 498383478, 498383467, 498383469, 498383450, 1228968356, 1228968358, 498383456,
  1228968359, 1228968361, 1228968363, 1228968365, 1228968368, 498383451, 1228968370, 154714217, 154714220, 154714224,
  1364242352, 1364242355, 687802899, 154721986, 154721988, 52039168, 52039169, 1118219201, 141124142,
];
const line = [];
for (const id of ids) {
  const { points: coords, tags } = ways.find((w) => w.id === id);
  if (tags.oneway !== 'yes' || !['2', '3'].includes(tags.lanes)) throw Error('Review way ' + id);
  coords.forEach(([lat, lon], i) => {
    const p = { lat, lon, id, lanes: Number(tags.lanes), bridge: tags.bridge === 'yes' };
    if (!i && line.length && distance(line.pop(), p) > 0.1) throw Error('Disconnected way ' + id);
    line.push(p);
  });
}
const mix = (a, b, t) => a + (b - a) * t;
const blend = (v) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const end = points.findIndex((p) => p.chainage >= 16440);
const base = points.slice(0, end + 1),
  length = base.at(-1).chainage;
function sample(path, key, value) {
  const i = path.findIndex((p) => p[key] > value);
  if (i <= 0) throw Error('Outside alignment ' + value);
  const a = path[i - 1],
    b = path[i],
    t = (value - a[key]) / (b[key] - a[key]);
  return { ...a, lat: mix(a.lat, b.lat, t), lon: mix(a.lon, b.lon, t) };
}
// Blend over the common approaches, then station by horizontal arc length.
// Longitude only selects the two clipping planes on these east-going tangents.
const clipped = [
  sample(line, 'lon', base[0].lon),
  ...line.filter((p) => p.lon > base[0].lon && p.lon < base[end].lon),
  sample(line, 'lon', base[end].lon),
];
function measure(path) {
  path[0].s = 0;
  for (let i = 1; i < path.length; i++) path[i].s = path[i - 1].s + distance(path[i - 1], path[i]);
  return path.at(-1).s;
}
const raw = measure(clipped);
const curve = base.map((p) => {
  const s = p.chainage,
    q = sample(clipped, 's', Math.min(raw - 1e-6, (s * raw) / length));
  const t = blend(s / 450) * blend((length - s) / 220);
  return { ...q, lat: mix(p.lat, q.lat, t), lon: mix(p.lon, q.lon, t) };
});
const total = measure(curve);
console.log({ length, total, difference: total - length });
// The historic ground profile is a low-frequency constraint, not deck survey data.
const stations = base.map((p) => p.chainage);
const fit = verticalCurves(
  stations,
  base.map((p) => p.height),
  260,
).heights;
const rows = base.map((p, i) => {
  const s = p.chainage,
    q = sample(curve, 's', Math.min(total - 1e-6, (s * total) / length));
  const t = blend(s / 850) * blend((length - s) / 850);
  return { ...q, height: mix(p.height, fit[i], t) };
});
for (let i = 1; i < end; i++) {
  if (!rows[i].bridge) continue;
  const a = i;
  while (rows[i].bridge) i++;
  console.log('deck', rows[a].id, stations[a], stations[i]);
  for (let j = a; j < i; j++)
    rows[j].height = mix(rows[a].height, rows[i].height, (stations[j] - stations[a]) / (stations[i] - stations[a]));
}
const table = rows.map((p) => [
  Math.round(p.lat * 1e7),
  Math.round(p.lon * 1e7),
  Math.round(p.height * 1000),
  p.id,
  p.lanes,
  +p.bridge,
]);
const file = 'src/world/generated/canyon.ts';
const content =
  '// scripts/hwy1/canyon.mjs · © OpenStreetMap contributors (ODbL 1.0)\nexport const canyon = ' +
  JSON.stringify(table) +
  ';\n';
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== content) throw Error('Rebuild ' + file);
} else writeFileSync(file, content);

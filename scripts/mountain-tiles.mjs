#!/usr/bin/env node
/**
 * Mountain tiles: the land within about 32 km of Highway 1, with a height every 97 m and what
 * covers it where OpenStreetMap says so (lakes, glaciers, towns, woods, farmland, open and bare
 * ground). The game draws them between the streamed corridor and the coarser far terrain.
 *
 *   node scripts/mountain-tiles.mjs build <tcr-highway-data.bin> <land-and-metro.json.gz> <tcr-surroundings.bin.json>
 *   node scripts/mountain-tiles.mjs check   # the packaged files are the ones the module lists
 *
 * Heights: Terrain Tiles on AWS Open Data (terrarium, zoom 10), in Canada built from the Canadian
 * Digital Elevation Model. Cover: OpenStreetMap contributors, ODbL 1.0. See docs/DATA-PROVENANCE.md.
 * The third file is tcr-surroundings.bin unpacked with `xz -dc`. All three are read as data only.
 *
 * A tile is one zoom 10 Web Mercator tile, 257 x 257 samples (it shares its last row and column with
 * its neighbours): gzip of the low bytes of the heights, their high bytes, then a cover byte each.
 * Heights are in units of 2 m, each stored as its zigzag difference from left + up - up-left.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ZOOM = 10, SAMPLES = 257, UNIT_M = 2;
/** Cover classes; a later one is painted over an earlier one. */
export const COVER = { unknown: 0, town: 1, farm: 2, wood: 3, open: 4, bare: 5, wet: 6, ice: 7, water: 8 };
const outDir = 'public/art/mountain-tiles', moduleOut = 'src/render/generated/mountain-tiles.ts';

/** The class of a mapped area from its tags, or undefined where it says nothing useful from afar. */
export function coverOf(t) {
  if (t.natural === 'water') return t.intermittent === 'yes' ? undefined : COVER.water;
  if (t.natural === 'glacier') return COVER.ice;
  if (t.natural === 'wetland' || t.natural === 'sand' || t.natural === 'shingle' || t.natural === 'beach') return COVER.wet;
  if (t.natural === 'bare_rock' || t.natural === 'scree' || t.landuse === 'quarry') return COVER.bare;
  if (t.natural === 'scrub' || t.natural === 'heath' || t.natural === 'grassland' || t.landuse === 'winter_sports') return COVER.open;
  if (t.natural === 'wood' || t.landuse === 'forest') return COVER.wood;
  if (['farmland', 'meadow', 'orchard', 'greenhouse_horticulture', 'plant_nursery', 'farmyard'].includes(t.landuse) || t.leisure === 'golf_course') return COVER.farm;
  if (['residential', 'industrial', 'commercial', 'retail'].includes(t.landuse)) return COVER.town;
  return undefined;
}

const SIZE = 256 * 2 ** ZOOM;
const px = lon => (lon + 180) / 360 * SIZE - .5;
const py = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * SIZE - .5; };

/** Fills an area given as loose line segments (even-odd), one sample to a pixel centre. */
export function fillSegments(segments, set) {
  let y0 = Infinity, y1 = -Infinity;
  for (const [, a, , b] of segments) { y0 = Math.min(y0, a, b); y1 = Math.max(y1, a, b); }
  const rows = new Map();
  for (const [ax, ay, bx, by] of segments) {
    if (ay === by) continue;
    const from = Math.ceil(Math.min(ay, by)), to = Math.ceil(Math.max(ay, by)) - 1;
    for (let y = from; y <= to; y++) { const x = ax + (bx - ax) * (y - ay) / (by - ay); let r = rows.get(y); if (!r) rows.set(y, r = []); r.push(x); }
  }
  for (const [y, xs] of rows) { xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= xs[i + 1]; x++) set(x, y); }
}

/** Mapped areas, as [class, segments in pixels]; ones with a gap in their outline are left out. */
/** `houses`: where buildings stand. */
function areas(landFile, surroundingsFile) {
  const out = [];
  const add = (cover, rings, whole) => {
    if (cover === undefined) return;
    const segments = [], ends = new Map(), end = p => { const k = `${p[0]},${p[1]}`; ends.set(k, (ends.get(k) ?? 0) + 1); };
    for (const ring of rings) { if (ring.length < 2) continue; end(ring[0]); end(ring.at(-1)); for (let i = 1; i < ring.length; i++) segments.push([px(ring[i - 1][1]), py(ring[i - 1][0]), px(ring[i][1]), py(ring[i][0])]); }
    if (!whole && [...ends.values()].some(n => n % 2)) return;
    if (segments.length > 2) out.push([cover, segments]);
  };
  const land = JSON.parse(gunzipSync(readFileSync(landFile)).toString('utf8'));
  for (const e of land.osm.find(o => o.name === 'land').elements) {
    const rings = e.type === 'way' ? [e.geometry ?? []] : (e.members ?? []).filter(m => m.type === 'way' && m.geometry).map(m => m.geometry);
    if (e.type !== 'node') add(coverOf(e.tags ?? {}), rings.map(g => g.filter(Boolean).map(p => [p.lat, p.lon])), false);
  }
  const near = JSON.parse(readFileSync(surroundingsFile, 'utf8'));
  for (const [, tags, outlines, , missing] of near.groups.land) {
    if (missing) continue;
    add(coverOf(tags), outlines.map(o => { let lat = o[0], lon = o[1]; const ring = [[lat / 1e6, lon / 1e6]]; for (let i = 2; i + 1 < o.length; i += 2) { lat += o[i]; lon += o[i + 1]; ring.push([lat / 1e6, lon / 1e6]); } return ring; }), false);
  }
  return { areas: out.sort((a, b) => a[0] - b[0]), houses: near.groups.buildings.map(b => b[2]?.[0]).filter(o => o?.length >= 2).map(o => [o[0] / 1e6, o[1] / 1e6]) };
}
/** The built-up part of Metro Vancouver, which the map gives as streets and houses more than as areas: everything low and dry in this box that is nothing else. */
const METRO = { south: 49.195, north: 49.302, west: -123.27, east: -122.76, belowM: 150 };

export function packTile(heights, cover) {
  const n = SAMPLES * SAMPLES, bytes = Buffer.alloc(n * 3);
  for (let y = 0; y < SAMPLES; y++) for (let x = 0; x < SAMPLES; x++) {
    const i = y * SAMPLES + x, guess = x && y ? heights[i - 1] + heights[i - SAMPLES] - heights[i - SAMPLES - 1] : x ? heights[i - 1] : y ? heights[i - SAMPLES] : 0, d = heights[i] - guess, u = d < 0 ? -d * 2 - 1 : d * 2;
    bytes[i] = u & 255; bytes[n + i] = u >> 8; bytes[n * 2 + i] = cover[i];
  }
  return gzipSync(bytes, { level: 9 });
}

async function build([highwayFile, landFile, surroundingsFile]) {
  const { readHighwayData } = await import('./highway-data.mjs');
  const data = readHighwayData(highwayFile), wanted = data.tiles.filter(t => t.z === ZOOM), have = new Set(wanted.map(t => `${t.x}/${t.y}`));
  const at = (x, y) => { const lon = (x + .5) / SIZE * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / SIZE))) * 180 / Math.PI; return data.sample(lat, lon, [ZOOM]); };
  const cover = new Map(wanted.map(t => [`${t.x}/${t.y}`, new Uint8Array(65536)]));
  const mapped = areas(landFile, surroundingsFile);
  // Where houses stand it is town, unless an area says better.
  for (const [lat, lon] of mapped.houses) { const x = Math.round(px(lon)), y = Math.round(py(lat)), c = cover.get(`${x >> 8}/${y >> 8}`); if (c) c[(y & 255) * 256 + (x & 255)] = COVER.town; }
  for (const [kind, segments] of mapped.areas) fillSegments(segments, (x, y) => { const c = cover.get(`${x >> 8}/${y >> 8}`); if (c) c[(y & 255) * 256 + (x & 255)] = kind; });
  rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true });
  const tiles = []; let total = 0; const share = {};
  for (const t of [...wanted].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const heights = new Int32Array(SAMPLES * SAMPLES), kinds = new Uint8Array(SAMPLES * SAMPLES); let max = 0;
    for (let y = 0; y < SAMPLES; y++) for (let x = 0; x < SAMPLES; x++) {
      // Past the last tile the edge sample stands in for the missing neighbour's first.
      let gx = t.x * 256 + x, gy = t.y * 256 + y;
      if (!have.has(`${gx >> 8}/${gy >> 8}`)) { if (have.has(`${gx - 1 >> 8}/${gy >> 8}`) && x === 256) gx--; else if (have.has(`${gx >> 8}/${gy - 1 >> 8}`) && y === 256) gy--; else { gx = Math.min(gx, t.x * 256 + 255); gy = Math.min(gy, t.y * 256 + 255); } }
      const i = y * SAMPLES + x, h = at(gx, gy) ?? at(Math.min(gx, t.x * 256 + 254), Math.min(gy, t.y * 256 + 254)) ?? 0;
      let kind = cover.get(`${gx >> 8}/${gy >> 8}`)[(gy & 255) * 256 + (gx & 255)];
      // The sea: its bed is below nought in the source.
      if (h <= .4 && (kind === 0 || kind === COVER.wet)) kind = COVER.water;
      if (kind === 0 && h < METRO.belowM) { const lon = (gx + .5) / SIZE * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (gy + .5) / SIZE))) * 180 / Math.PI; if (lat > METRO.south && lat < METRO.north && lon > METRO.west && lon < METRO.east) kind = COVER.town; }
      heights[i] = Math.round(Math.max(0, h) / UNIT_M); kinds[i] = kind; max = Math.max(max, h); share[kind] = (share[kind] ?? 0) + 1;
    }
    const bytes = packTile(heights, kinds), sha = createHash('sha256').update(bytes).digest('hex'), name = `${ZOOM}-${t.x}-${t.y}-${sha.slice(0, 12)}.bin`;
    writeFileSync(path.join(outDir, name), bytes); total += bytes.length;
    tiles.push([t.x, t.y, sha.slice(0, 12), bytes.length, Math.round(max)]);
  }
  mkdirSync(path.dirname(moduleOut), { recursive: true });
  writeFileSync(moduleOut, `// Generated by scripts/mountain-tiles.mjs build. Do not edit.\n// Heights: Terrain Tiles (AWS Open Data) from the Canadian Digital Elevation Model (Natural Resources Canada). Cover: OpenStreetMap contributors, ODbL 1.0.\n/** Zoom ${ZOOM} tile column and row, checksum, size in bytes and highest point (m). */\nexport const MOUNTAIN_TILES: ReadonlyArray<readonly [x: number, y: number, hash: string, bytes: number, maxM: number]> = [\n${tiles.map(t => `  ${JSON.stringify(t)},`).join('\n')}\n];\n`);
  console.log(`${tiles.length} tiles, ${(total / 1e6).toFixed(1)} MB; samples by cover`, share);
}
function check() {
  const listed = [...readFileSync(moduleOut, 'utf8').matchAll(/^ {2}\[(\d+),(\d+),"([0-9a-f]+)",(\d+),/gm)], files = new Set(readdirSync(outDir));
  const bad = listed.filter(([, x, y, hash, size]) => { const name = `${ZOOM}-${x}-${y}-${hash}.bin`; if (!files.delete(name)) return true; const b = readFileSync(path.join(outDir, name)); return b.length !== Number(size) || createHash('sha256').update(b).digest('hex').slice(0, 12) !== hash; });
  if (!listed.length || bad.length || files.size) { console.error(`mountain tiles differ from their list: ${bad.length} missing or changed, ${files.size} not listed`); process.exitCode = 1; } else console.log(`${listed.length} mountain tiles up to date`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [command, ...files] = process.argv.slice(2);
  if (command === 'build' && files.length === 3 && files.every(existsSync)) await build(files);
  else if (command === 'check') check();
  else { console.error('usage: mountain-tiles.mjs build <tcr-highway-data.bin> <land-and-metro.json.gz> <surroundings.json> | check'); process.exitCode = 2; }
}

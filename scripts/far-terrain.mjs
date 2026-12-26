#!/usr/bin/env node
/**
 * Far terrain (distant land): coarse height tiles along the whole drive, from Horseshoe Bay to
 * Borden-Carleton, drawn beyond the streamed corridor so the Coast Mountains, Cheam, Mount
 * Baker, the Monashees, the Selkirks at Rogers Pass and the Rockies, and beyond them the prairie
 * uplands, the hills of the Shield, the Laurentians, the Appalachians and the great lakes show on
 * the horizon. The game loads only the tiles within about 110 km of the camera.
 *
 *   node scripts/far-terrain.mjs fetch   # download Terrain Tiles (needs network), cache in artifacts/temp/far-terrain
 *   node scripts/far-terrain.mjs build   # resample to tiles, write public/art/far-terrain/*.bin and src/render/generated/far-terrain.ts
 *   node scripts/far-terrain.mjs check   # rebuild from the cache and compare with what is committed
 *   node scripts/far-terrain.mjs check --packaged   # the same without the cache: files, hashes and coverage only
 *
 * The 100 tiles of the road to Banff (tools/far-terrain/kept-tiles.json) are never rebuilt: they
 * keep the bytes they were first packaged with, and no source image is needed for them.
 *
 * Source: Terrain Tiles on AWS Open Data (terrarium PNG encoding). In Canada the tiles are
 * built from the Canadian Digital Elevation Model (Natural Resources Canada, Open Government
 * Licence – Canada) and SRTM (NASA, public domain); south of 49 N from USGS 3DEP and SRTM
 * (public domain). Heights are metres above sea level; the runtime converts them to the
 * route frame's ellipsoidal heights with an offset measured on the road for the kept tiles, and
 * with the geoid height at each corner for the others (from the road profile, which carries both
 * heights at every sample). Lakes and rivers of the new tiles are marked in the samples: see
 * WATER_FLAG and tools/far-terrain/highway-1-far.json.
 */
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {gunzipSync, inflateSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const FAR_TERRAIN = {
  id: 'hwy1-far',
  // Tile size in degrees (about 54 km east-west and 55 km north-south at 50 N) and sample spacing (~430 m).
  tileLon: 0.75, tileLat: 0.5, dLon: 0.006, dLat: 0.004,
  // Tiles whose box comes within this distance of the route are packaged.
  reachKm: 115,
  zoom: 9,
  tileUrl: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  // Every section of the race, in road order.
  routeDirs: JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')).legs.map(leg => leg.world),
};
const cacheDir = 'artifacts/temp/far-terrain', outDir = 'public/art/far-terrain', moduleOut = 'src/render/generated/far-terrain.ts', keptFile = 'tools/far-terrain/kept-tiles.json',
  configFile = 'tools/far-terrain/highway-1-far.json', hashFile = 'tools/far-terrain/tile-hashes.json', profileFile = 'assets/geodata/national-road-profile-candidates-ottawa-v2-refined-v1.json.gz';
/** Added to the height of a sample that lies on a lake, a river or the sea. No land is near this high. */
export const WATER_FLAG = 16384;
/** West of this tile edge the far land stands at the one height offset measured on the road to Banff, as before. */
const MEASURED_TO_LON = -115.5;

const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
const cachePath = (z, x, y) => path.join(cacheDir, `${z}-${x}-${y}.png`);

const boxKey = box => `${box.south},${box.west}`;
/** The tiles of the road to Banff, packaged before the rest of the route: kept byte for byte, by box. */
export function keptTiles() {
  return new Map(JSON.parse(readFileSync(keptFile, 'utf8')).tiles.map(tile => [boxKey(tile), tile]));
}

/** Route points (lat, lon) every ~1 km over every leg of the drive that is present. */
function routePoints(spec) {
  const pts = [];
  for (const dir of spec.routeDirs) {
    if (!existsSync(dir)) continue;
    const file = readdirSync(dir).find(f => /^route-[0-9a-f]+\.json$/.test(f)); if (!file) continue;
    const route = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
    let last = -Infinity;
    for (const p of route.points) if (p.chainage - last >= 1000) { pts.push([p.lat, p.lon]); last = p.chainage; }
  }
  if (!pts.length) throw new Error('No route found under ' + spec.routeDirs.join(', '));
  return pts;
}
/** Distance in km from a point to a lat/lon box (equirectangular, fine at this scale). */
function boxDistanceKm(lat, lon, box) {
  const clat = Math.min(box.north, Math.max(box.south, lat)), clon = Math.min(box.east, Math.max(box.west, lon));
  return Math.hypot((lat - clat) * 111.2, (lon - clon) * 111.2 * Math.cos(lat * Math.PI / 180));
}
/** The packaged tiles: every tile of the regular lattice within reach of the route. */
export function tileBoxes(spec = FAR_TERRAIN) {
  const pts = routePoints(spec), latMin = Math.min(...pts.map(p => p[0])), latMax = Math.max(...pts.map(p => p[0])), lonMin = Math.min(...pts.map(p => p[1])), lonMax = Math.max(...pts.map(p => p[1]));
  const pad = spec.reachKm / 70, boxes = [];
  const i0 = Math.floor((latMin - pad) / spec.tileLat), i1 = Math.ceil((latMax + pad) / spec.tileLat), j0 = Math.floor((lonMin - pad * 1.6) / spec.tileLon), j1 = Math.ceil((lonMax + pad * 1.6) / spec.tileLon);
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
    const box = {south: +(i * spec.tileLat).toFixed(4), west: +(j * spec.tileLon).toFixed(4), north: +((i + 1) * spec.tileLat).toFixed(4), east: +((j + 1) * spec.tileLon).toFixed(4)};
    if (pts.some(([lat, lon]) => boxDistanceKm(lat, lon, box) <= spec.reachKm)) boxes.push(box);
  }
  return boxes;
}
/** The source images whose pixels the boxes' samples read (bilinear: half a pixel beyond each edge). */
function sourceTiles(spec, boxes) {
  const z = spec.zoom, set = new Set(), index = v => Math.floor(v / 256);
  for (const b of boxes) for (let x = index(tileX(b.west, z) * 256 - .5); x <= index(tileX(b.east, z) * 256 + .5); x++)
    for (let y = index(tileY(b.north, z) * 256 - .5); y <= index(tileY(b.south, z) * 256 + .5); y++) set.add(`${x},${y}`);
  return [...set].map(k => k.split(',').map(Number));
}

/** Minimal PNG decoder for 8-bit RGB/RGBA non-interlaced images (the terrarium tiles). */
export function decodePng(bytes) {
  if (bytes.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG');
  let off = 8, width = 0, height = 0, colourType = 0, depth = 0; const idat = [];
  while (off < bytes.length) {
    const len = bytes.readUInt32BE(off), type = bytes.toString('ascii', off + 4, off + 8), data = bytes.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; colourType = data[9]; if (data[12]) throw new Error('Interlaced PNG'); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || (colourType !== 2 && colourType !== 6)) throw new Error(`Unsupported PNG ${depth}/${colourType}`);
  const bpp = colourType === 6 ? 4 : 3, stride = width * bpp, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[y * stride + i - bpp] : 0, b = y ? out[(y - 1) * stride + i] : 0, c = i >= bpp && y ? out[(y - 1) * stride + i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a; else if (filter === 2) v += b; else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + i] = v & 255;
    }
  }
  return {width, height, bpp, data: out};
}

/** One image; a dropped connection is tried again after a pause, an HTTP error is not. */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    let res, bytes;
    try { res = await fetch(url, {headers: {'user-agent': 'route-builder/1.0'}}); bytes = Buffer.from(await res.arrayBuffer()); }
    catch (error) { if (attempt >= 5) throw error; await new Promise(done => setTimeout(done, 5000 * attempt)); continue; }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return bytes;
  }
}
/** Downloads the images still missing from the cache, a few at a time, under a generic client name. */
async function fetchTiles(spec) {
  mkdirSync(cacheDir, {recursive: true});
  const z = spec.zoom, kept = keptTiles(), wanted = sourceTiles(spec, tileBoxes(spec).filter(b => !kept.has(boxKey(b)))).filter(([x, y]) => !existsSync(cachePath(z, x, y)));
  let done = 0;
  const worker = async () => {
    for (let next = wanted.shift(); next; next = wanted.shift()) {
      const [x, y] = next, url = spec.tileUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
      const bytes = await download(url); decodePng(bytes);
      writeFileSync(cachePath(z, x, y), bytes); if (++done % 25 === 0) console.log(`fetched ${done}, ${wanted.length} left`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`fetched ${done} source tiles`);
}

/** The source images as one grid of heights, for the named waters and the search for flat ones. */
function sourceGrid(spec, tiles) {
  const xs = tiles.map(t => t[0]), ys = tiles.map(t => t[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const width = (Math.max(...xs) - x0 + 1) * 256, height = (Math.max(...ys) - y0 + 1) * 256, z = spec.zoom, at = new Float32Array(width * height).fill(NaN);
  for (const [x, y] of tiles) {
    const file = cachePath(z, x, y); if (!existsSync(file)) throw new Error(`Missing ${file}; run fetch first`);
    const t = decodePng(readFileSync(file)); if (t.width !== 256 || t.height !== 256) throw new Error(`${file} is not 256 pixels square`);
    for (let r = 0, k = 0; r < 256; r++) for (let c = 0, o = ((y - y0) * 256 + r) * width + (x - x0) * 256; c < 256; c++, k += t.bpp, o++) at[o] = t.data[k] * 256 + t.data[k + 1] + t.data[k + 2] / 256 - 32768;
  }
  const scale = 256 * 2 ** z;
  return {width, height, at, column: lon => Math.floor((lon + 180) / 360 * scale - x0 * 256), row: lat => Math.floor(tileY(lat, z) * 256 - y0 * 256), px: x0 * 256, py: y0 * 256,
    lon: c => (c + .5 + x0 * 256) / scale * 360 - 180, lat: r => Math.atan(Math.sinh(Math.PI * (1 - 2 * (r + .5 + y0 * 256) / scale))) * 180 / Math.PI,
    pixelKm2: lat => (40075.017 * Math.cos(lat * Math.PI / 180) / scale) ** 2};
}
const inBox = (box, lon, lat) => lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3];
/** Which source pixels are water: the named waters, and small lakes by their level shore (see the config's note). */
function waterMask(grid, config) {
  const {width: W, height: Hh, at: H} = grid, water = new Uint8Array(W * Hh), found = [];
  const K = 2, core = new Uint8Array(W * Hh), flat = new Uint8Array(W * Hh), seen = new Uint8Array(W * Hh);
  // A pixel whose 5 x 5 neighbourhood (about 1 km) is one level, and everything in such a neighbourhood.
  for (let r = K; r < Hh - K; r++) for (let c = K; c < W - K; c++) {
    const i = r * W + c, h = H[i]; if (h !== h || H[i - 1] !== h || H[i + 1] !== h) continue;
    let level = true; for (let a = -K; a <= K && level; a++) for (let b = -K; b <= K; b++) if (H[i + a * W + b] !== h) { level = false; break; }
    if (level) { core[i] = 1; for (let a = -K; a <= K; a++) flat.fill(1, i + a * W - K, i + a * W + K + 1); }
  }
  for (let i = 0; i < W * Hh; i++) {
    if (!core[i] || seen[i]) continue;
    const h = H[i], patch = [i]; seen[i] = 1; let lower = 0, shore = 0, rows = 0, columns = 0;
    for (let k = 0; k < patch.length; k++) {
      const p = patch[k]; rows += Math.floor(p / W); columns += p % W;
      for (const j of [p - 1, p + 1, p - W, p + W]) { const v = H[j]; if (v === h) { if (!seen[j]) { seen[j] = 1; patch.push(j); } } else if (v === v) { shore++; if (v < h && !flat[j]) lower++; } }
    }
    const lat = grid.lat(rows / patch.length), lon = grid.lon(columns / patch.length);
    if (patch.length * grid.pixelKm2(lat) < config.flat.minKm2 || lower > shore * config.flat.maxLowerShare || !config.flat.within.some(box => inBox(box, lon, lat))) continue;
    for (const p of patch) water[p] = 1;
  }
  for (const lake of config.named) {
    const [west, south, east, north] = lake.within, c0 = grid.column(west), c1 = grid.column(east), r0 = grid.row(north), r1 = grid.row(south), start = grid.row(lake.at[0]) * W + grid.column(lake.at[1]);
    const wet = j => H[j] >= lake.minM && H[j] <= lake.maxM; if (!wet(start)) throw new Error(`${lake.name}: the source reads ${H[start]} m at ${lake.at.join(', ')}, not ${lake.minM} to ${lake.maxM} m`);
    const mine = new Uint8Array(W * Hh), patch = [start]; mine[start] = 1;
    for (let k = 0; k < patch.length; k++) {
      const p = patch[k], r = Math.floor(p / W), c = p % W; water[p] = 1;
      for (const [rr, cc] of [[r, c - 1], [r, c + 1], [r - 1, c], [r + 1, c]]) { const j = rr * W + cc; if (rr >= r0 && rr <= r1 && cc >= c0 && cc <= c1 && !mine[j] && wet(j)) { mine[j] = 1; patch.push(j); } }
    }
    found.push({name: lake.name, km2: Math.round(patch.length * grid.pixelKm2(lake.at[0]))});
  }
  return {water, found};
}

/** Resampled heights (metres above sea level, the sea clamped to -2 m; WATER_FLAG added on water), rows south to north. */
function sampleBox(spec, box, pixel, wet) {
  const columns = Math.round((box.east - box.west) / spec.dLon) + 1, rows = Math.round((box.north - box.south) / spec.dLat) + 1, z = spec.zoom;
  const heights = new Int16Array(columns * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const lon = box.west + c * spec.dLon, lat = box.south + r * spec.dLat;
    const fx = tileX(lon, z) * 256 - .5, fy = tileY(lat, z) * 256 - .5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const nx = Math.round(fx), ny = Math.round(fy), lake = wet(nx, ny);
    // Water keeps its own level: a mean with the bank would lift the shore's samples out of it.
    const h = lake ? pixel(nx, ny) : pixel(ix, iy) * (1 - u) * (1 - v) + pixel(ix + 1, iy) * u * (1 - v) + pixel(ix, iy + 1) * (1 - u) * v + pixel(ix + 1, iy + 1) * u * v;
    heights[r * columns + c] = Math.round(Math.max(-2, Math.min(5000, h))) + (lake ? WATER_FLAG : 0);
  }
  return {columns, rows, heights};
}

/** Geoid height (ellipsoidal minus sea-level height) at a place: the road profile's own, weighted by nearness. */
function geoidField() {
  const profile = JSON.parse(gunzipSync(readFileSync(profileFile))), at = []; let last = -Infinity;
  for (const part of profile.profiles) if (part.numericCandidateAvailable) for (const [lon, lat, m, sea, ellipsoid] of part.samples) if (m - last >= 5000) { at.push([lat, lon, ellipsoid - sea]); last = m; }
  return (lat, lon) => {
    const k = Math.cos(lat * Math.PI / 180); let sum = 0, weight = 0;
    for (const [a, b, n] of at) { const w = 1 / ((lat - a) ** 2 + ((lon - b) * k) ** 2 + 1e-3) ** 2; sum += n * w; weight += w; }
    return sum / weight;
  };
}

const tileName = (spec, box, sha) => `${spec.id}-${box.south.toFixed(2).replace('.', 'p')}n-${(-box.west).toFixed(2).replace('.', 'p')}w-${sha.slice(0, 12)}.bin`;

/** The generated module and hash list from the finished tiles; a row a tile, so the game's code stays small. */
function moduleText(spec, tiles, geoid) {
  // On the line where the measured offset ends, 'w' stands for it: the next tiles ease from it to the geoid.
  const corner = (lat, lon) => lon <= MEASURED_TO_LON ? 'w' : Math.round(geoid(lat, lon) * 10);
  const row = t => [t.south, t.west, t.sha256.slice(0, 12), t.maxHeightM, ...(t.west < MEASURED_TO_LON ? [] : [[0, 0], [0, 1], [1, 0], [1, 1]].map(([n, e]) => corner(t.south + n * spec.tileLat, t.west + e * spec.tileLon)))].join(' ');
  const meta = {id: spec.id, dLon: spec.dLon, dLat: spec.dLat, tileLon: spec.tileLon, tileLat: spec.tileLat, columns: Math.round(spec.tileLon / spec.dLon) + 1, rows: Math.round(spec.tileLat / spec.dLat) + 1, waterFlag: WATER_FLAG,
    encoding: `Int16 little-endian metres above sea level (plus ${WATER_FLAG} on water beyond the first ${tiles.filter(t => t.kept).length} tiles), row-major from the south-west corner, rows northward; neighbouring tiles share their edge samples`,
    source: `Terrain Tiles (AWS Open Data, terrarium encoding, zoom ${spec.zoom}), built from the Canadian Digital Elevation Model (Natural Resources Canada), USGS 3DEP and SRTM (NASA)`,
    attribution: 'Distant terrain contains information licensed under the Open Government Licence – Canada (CDEM, Natural Resources Canada); USGS 3DEP and SRTM (NASA), public domain.'};
  return `// Generated by scripts/far-terrain.mjs build. Do not edit.
import { farTileRows } from '../far-tiles';

const META = ${JSON.stringify(meta, null, 1)};
// South, west, first 12 digits of the file's SHA-256 and highest sample of each tile, the tiles of the
// road to Banff first; east of ${MEASURED_TO_LON} also the geoid height at the south-west, south-east,
// north-west and north-east corner in decimetres (w: the offset measured on the road west of there).
export const FAR_TERRAIN_TILES = { ...META, tiles: farTileRows(META, \`
${tiles.map(row).join('\n')}\`) };
`;
}

function build(spec, write) {
  const boxes = tileBoxes(spec), kept = keptTiles(), fresh = boxes.filter(b => !kept.has(boxKey(b))), config = JSON.parse(readFileSync(configFile, 'utf8'));
  for (const key of kept.keys()) if (!boxes.some(b => boxKey(b) === key)) throw new Error(`Kept tile ${key} is out of reach of the route`);
  const grid = sourceGrid(spec, sourceTiles(spec, fresh)), {water, found} = waterMask(grid, config);
  const index = (px, py) => { const c = px - grid.px, r = py - grid.py; if (c < 0 || r < 0 || c >= grid.width || r >= grid.height) throw new Error('Source pixel out of reach'); return r * grid.width + c; };
  const pixel = (px, py) => { const h = grid.at[index(px, py)]; if (h !== h) throw new Error('Source image missing'); return h; }, wet = (px, py) => water[index(px, py)] === 1;
  const tiles = [], files = new Map(); let waterSamples = 0;
  for (const box of boxes) {
    const old = kept.get(boxKey(box));
    if (old) { tiles.push({...old, kept: true}); files.set(tileName(spec, box, old.sha256), null); continue; }
    const {heights} = sampleBox(spec, box, pixel, wet);
    const bytes = Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength), sha = createHash('sha256').update(bytes).digest('hex');
    let max = -Infinity; for (const h of heights) { const lake = h >= WATER_FLAG / 2; if (lake) waterSamples++; max = Math.max(max, lake ? h - WATER_FLAG : h); }
    tiles.push({south: box.south, west: box.west, maxHeightM: max, sha256: sha}); files.set(tileName(spec, box, sha), bytes);
  }
  tiles.sort((a, b) => Number(!!b.kept) - Number(!!a.kept));
  const module = moduleText(spec, tiles, geoidField());
  const hashes = JSON.stringify(Object.fromEntries(tiles.map(t => [tileName(spec, t, t.sha256), t.sha256])), null, 1) + '\n';
  if (write) {
    mkdirSync(outDir, {recursive: true}); mkdirSync(path.dirname(moduleOut), {recursive: true});
    for (const old of readdirSync(outDir)) if (old.endsWith('.bin') && !files.has(old)) rmSync(path.join(outDir, old));
    for (const [name, bytes] of files) if (bytes) writeFileSync(path.join(outDir, name), bytes);
    writeFileSync(moduleOut, module); writeFileSync(hashFile, hashes);
    for (const {name, km2} of found) console.log(`water: ${name} ${km2} km2`);
    console.log(`wrote ${fresh.length} tiles beyond the ${kept.size} kept ones (highest ${Math.max(...tiles.map(t => t.maxHeightM))} m, ${waterSamples} water samples) to ${outDir} and ${moduleOut}`);
  }
  return {module, hashes, files};
}

/** What is wrong with the packaged tiles, without the source images: a missing, changed or superfluous file, or a gap along the route. */
export function packagedProblems(spec = FAR_TERRAIN) {
  const problems = [], hashes = existsSync(hashFile) ? JSON.parse(readFileSync(hashFile, 'utf8')) : {}, kept = keptTiles(), boxes = tileBoxes(spec), names = new Set(Object.keys(hashes)), module = existsSync(moduleOut) ? readFileSync(moduleOut, 'utf8') : '';
  const byBox = new Map([...names].map(name => [name.slice(0, name.lastIndexOf('-')), name]));
  if (boxes.length !== names.size) problems.push(`${names.size} tiles packaged, the route needs ${boxes.length}`);
  for (const box of boxes) {
    const name = byBox.get(tileName(spec, box, '').replace(/-\.bin$/, '')); if (!name) { problems.push(`no tile at ${boxKey(box)}`); continue; }
    const old = kept.get(boxKey(box)); if (old && old.sha256 !== hashes[name]) problems.push(`${name} is not the tile first packaged for the road to Banff`);
    const file = path.join(outDir, name); if (!existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex') !== hashes[name]) problems.push(`${name} is missing or changed`);
    if (!module.includes(`\n${box.south} ${box.west} ${hashes[name].slice(0, 12)} `)) problems.push(`${name} is not in ${moduleOut}`);
  }
  for (const file of readdirSync(outDir)) if (file.endsWith('.bin') && !names.has(file)) problems.push(`${file} is no longer used`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'fetch') await fetchTiles(FAR_TERRAIN);
  else if (command === 'build') build(FAR_TERRAIN, true);
  else if (command === 'check') {
    const problems = packagedProblems();
    if (!process.argv.includes('--packaged')) { const {module, hashes} = build(FAR_TERRAIN, false); if (readFileSync(moduleOut, 'utf8') !== module || readFileSync(hashFile, 'utf8') !== hashes) problems.push(`${moduleOut} does not match the source images`); }
    if (problems.length) { console.error(`far terrain is out of date (run node scripts/far-terrain.mjs build):\n${problems.join('\n')}`); process.exitCode = 1; } else console.log('far terrain up to date');
  } else { console.error('usage: far-terrain.mjs fetch|build|check [--packaged]'); process.exitCode = 2; }
}

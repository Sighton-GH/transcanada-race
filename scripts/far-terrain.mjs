#!/usr/bin/env node
/**
 * Far terrain (distant mountains): coarse height tiles along the whole drive, from Horseshoe
 * Bay to Banff, drawn beyond the streamed corridor so the Coast Mountains, Cheam, Mount Baker,
 * the Thompson and Shuswap hills, the Monashees, the Selkirks at Rogers Pass and the Rockies
 * show on the horizon. The game loads only the tiles within about 110 km of the camera.
 *
 *   node scripts/far-terrain.mjs fetch   # download Terrain Tiles (needs network), cache in artifacts/temp/far-terrain
 *   node scripts/far-terrain.mjs build   # resample to tiles, write public/art/far-terrain/*.bin and src/render/generated/far-terrain.ts
 *   node scripts/far-terrain.mjs check   # rebuild from the cache and compare with what is committed
 *
 * Source: Terrain Tiles on AWS Open Data (terrarium PNG encoding). In Canada the tiles are
 * built from the Canadian Digital Elevation Model (Natural Resources Canada, Open Government
 * Licence – Canada) and SRTM (NASA, public domain); south of 49 N from USGS 3DEP and SRTM
 * (public domain). Heights are metres above sea level; the runtime converts them to the
 * route frame with the route's own height offset.
 */
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import path from 'node:path';

export const FAR_TERRAIN = {
  id: 'hwy1-far',
  // Tile size in degrees (about 54 km east-west and 55 km north-south at 50 N) and sample spacing (~430 m).
  tileLon: 0.75, tileLat: 0.5, dLon: 0.006, dLat: 0.004,
  // Tiles whose box comes within this distance of the route are packaged.
  reachKm: 115,
  zoom: 9,
  tileUrl: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  routeDirs: ['assets/geodata/hope-drive/world', 'assets/geodata/hwy1-hope-cache-creek/world', 'assets/geodata/hwy1-cache-creek-kamloops/world',
    'assets/geodata/hwy1-kamloops-salmon-arm/world', 'assets/geodata/hwy1-salmon-arm-revelstoke/world', 'assets/geodata/hwy1-revelstoke-golden/world',
    'assets/geodata/hwy1-golden-banff/world'],
};
const cacheDir = 'artifacts/temp/far-terrain', outDir = 'public/art/far-terrain', moduleOut = 'src/render/generated/far-terrain.ts';

const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
const cachePath = (z, x, y) => path.join(cacheDir, `${z}-${x}-${y}.png`);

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
function sourceTiles(spec, boxes) {
  const z = spec.zoom, set = new Set();
  for (const b of boxes) for (let x = Math.floor(tileX(b.west, z)) - 1; x <= Math.floor(tileX(b.east, z)) + 1; x++) for (let y = Math.floor(tileY(b.north, z)) - 1; y <= Math.floor(tileY(b.south, z)) + 1; y++) set.add(`${x},${y}`);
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

async function fetchTiles(spec) {
  mkdirSync(cacheDir, {recursive: true});
  const z = spec.zoom;
  for (const [x, y] of sourceTiles(spec, tileBoxes(spec))) {
    const file = cachePath(z, x, y); if (existsSync(file)) continue;
    const url = spec.tileUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y), res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer())); console.log('fetched', file);
  }
}

/** Resampled heights (metres above sea level, sea and lakes clamped to -2 m), rows south to north. */
function sampleBox(spec, box, pixel) {
  const columns = Math.round((box.east - box.west) / spec.dLon) + 1, rows = Math.round((box.north - box.south) / spec.dLat) + 1, z = spec.zoom;
  const heights = new Int16Array(columns * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const lon = box.west + c * spec.dLon, lat = box.south + r * spec.dLat;
    const fx = tileX(lon, z) * 256 - .5, fy = tileY(lat, z) * 256 - .5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const h = pixel(ix, iy) * (1 - u) * (1 - v) + pixel(ix + 1, iy) * u * (1 - v) + pixel(ix, iy + 1) * (1 - u) * v + pixel(ix + 1, iy + 1) * u * v;
    heights[r * columns + c] = Math.round(Math.max(-2, Math.min(5000, h)));
  }
  return {columns, rows, heights};
}

function build(spec, write) {
  const boxes = tileBoxes(spec), z = spec.zoom, decoded = new Map();
  const pixel = (px, py) => {
    const tx = Math.floor(px / 256), ty = Math.floor(py / 256), key = `${tx},${ty}`;
    let t = decoded.get(key);
    if (!t) { const file = cachePath(z, tx, ty); if (!existsSync(file)) throw new Error(`Missing ${file}; run fetch first`); t = decodePng(readFileSync(file)); decoded.set(key, t); }
    const i = ((py - ty * 256) * 256 + (px - tx * 256)) * t.bpp;
    return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
  };
  const tiles = [], files = new Map();
  for (const box of boxes) {
    const {columns, rows, heights} = sampleBox(spec, box, pixel);
    const bytes = Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength), sha = createHash('sha256').update(bytes).digest('hex');
    const name = `${spec.id}-${box.south.toFixed(2).replace('.', 'p')}n-${(-box.west).toFixed(2).replace('.', 'p')}w-${sha.slice(0, 12)}.bin`;
    let max = -Infinity; for (const h of heights) max = Math.max(max, h);
    tiles.push({west: box.west, south: box.south, columns, rows, url: `/art/far-terrain/${name}`, sha256: sha, bytes: bytes.length, maxHeightM: max});
    files.set(name, bytes);
  }
  const meta = {id: spec.id, dLon: spec.dLon, dLat: spec.dLat, tileLon: spec.tileLon, tileLat: spec.tileLat,
    encoding: 'Int16 little-endian metres above sea level, row-major from the south-west corner, rows northward; neighbouring tiles share their edge samples',
    source: `Terrain Tiles (AWS Open Data, terrarium encoding, zoom ${spec.zoom}), built from the Canadian Digital Elevation Model (Natural Resources Canada), USGS 3DEP and SRTM (NASA)`,
    attribution: 'Distant terrain contains information licensed under the Open Government Licence – Canada (CDEM, Natural Resources Canada); USGS 3DEP and SRTM (NASA), public domain.',
    tiles};
  const module = `// Generated by scripts/far-terrain.mjs build. Do not edit.\nexport const FAR_TERRAIN_TILES = ${JSON.stringify(meta, null, 1)} as const;\n`;
  if (write) {
    mkdirSync(outDir, {recursive: true}); mkdirSync(path.dirname(moduleOut), {recursive: true});
    for (const old of readdirSync(outDir)) if (old.endsWith('.bin') && !files.has(old)) rmSync(path.join(outDir, old));
    for (const [name, bytes] of files) writeFileSync(path.join(outDir, name), bytes);
    writeFileSync(moduleOut, module);
    const total = [...files.values()].reduce((n, b) => n + b.length, 0);
    console.log(`wrote ${files.size} tiles (${total} bytes, highest ${Math.max(...tiles.map(t => t.maxHeightM))} m) to ${outDir} and ${moduleOut}`);
  }
  return {module, files};
}

const command = process.argv[2];
if (command === 'fetch') await fetchTiles(FAR_TERRAIN);
else if (command === 'build') build(FAR_TERRAIN, true);
else if (command === 'check') {
  const {module, files} = build(FAR_TERRAIN, false);
  const stale = !existsSync(moduleOut) || readFileSync(moduleOut, 'utf8') !== module || [...files.keys()].some(f => !existsSync(path.join(outDir, f)));
  if (stale) { console.error('far terrain is out of date: run node scripts/far-terrain.mjs build'); process.exitCode = 1; } else console.log('far terrain up to date');
} else if (command) { console.error('usage: far-terrain.mjs fetch|build|check'); process.exitCode = 2; }

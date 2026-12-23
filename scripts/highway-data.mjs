/**
 * Reads tcr-highway-data.bin: the public map and height data along Highway 1 that the owner
 * collects with one script (docs/CORRIDOR-TOOLS.md). OpenStreetMap contributors (ODbL 1.0) and
 * Terrain Tiles on AWS Open Data. The file is data only: nothing in it is run.
 */
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';

const MAX_BLOCK = 2 ** 30;
export function readHighwayData(file) {
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 8) !== 'TCRHWY1\n') throw new Error(`${file} is not a tcr-highway-data file`);
  const n = b.readUInt32LE(8), lengths = JSON.parse(b.toString('utf8', 12, 12 + n)), at = [];
  let end = 12 + n; for (const length of lengths) { at.push([end, end + length]); end += length; }
  if (end !== b.length) throw new Error(`${file} is incomplete: ${b.length} bytes in place of ${end}`);
  const block = i => brotliDecompressSync(b.subarray(...at[i]), { maxOutputLength: MAX_BLOCK });
  const first = block(0), head = JSON.parse(first.toString('utf8', 4, 4 + first.readUInt32LE(0)));
  if (head.schema !== 'tcr-highway-data/1') throw new Error(`Unknown schema ${head.schema}`);
  const tiles = new Map(head.tiles.map((t, i) => [`${t.z}/${t.x}/${t.y}`, i])), decoded = new Map(), blocks = new Map();
  /** 256 x 256 heights of a tile, metres above sea level. */
  const heights = i => {
    let h = decoded.get(i); if (h) return h;
    const k = 1 + (i >> 3); let raw = blocks.get(k); if (!raw) { blocks.set(k, raw = block(k)); if (blocks.size > 12) blocks.delete(blocks.keys().next().value); }
    const v = new Int32Array(65536), off = (i & 7) * 131072, scale = head.tiles[i].scale;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const p = y * 256 + x, u = raw[off + p] | (raw[off + 65536 + p] << 8), d = (u >>> 1) ^ -(u & 1);
      v[p] = d + (x && y ? v[p - 1] + v[p - 256] - v[p - 257] : x ? v[p - 1] : y ? v[p - 256] : 0);
    }
    decoded.set(i, h = Float32Array.from(v, q => q / scale));
    if (decoded.size > 600) decoded.delete(decoded.keys().next().value);
    return h;
  };
  const pixel = (z, px, py) => { const i = tiles.get(`${z}/${px >> 8}/${py >> 8}`); return i === undefined ? undefined : heights(i)[(py & 255) * 256 + (px & 255)]; };
  const zooms = [...new Set(head.tiles.map(t => t.z))].sort((a, b) => b - a);
  /** Height of the land, from the finest tiles that cover the point; undefined outside them. */
  const sample = (lat, lon, zs = zooms) => {
    const r = lat * Math.PI / 180;
    for (const z of zs) {
      const size = 256 * 2 ** z, fx = (lon + 180) / 360 * size - .5, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * size - .5, x = Math.floor(fx), y = Math.floor(fy), a = fx - x, c = fy - y;
      const p = [pixel(z, x, y), pixel(z, x + 1, y), pixel(z, x, y + 1), pixel(z, x + 1, y + 1)];
      if (p.every(v => v !== undefined)) return (p[0] * (1 - a) + p[1] * a) * (1 - c) + (p[2] * (1 - a) + p[3] * a) * c;
    }
    return undefined;
  };
  const elements = name => head.osm.filter(o => o.name === name || o.name.startsWith(`${name}-`)).flatMap(o => o.elements ?? []);
  return { ...head, elements, sample };
}

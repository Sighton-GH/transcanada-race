// Read-only access to the pinned CanElevation MRDEM 30 m DTM (a public cloud-optimized
// GeoTIFF, Open Government Licence - Canada). Only the 512 x 512 source tiles that the
// corridor needs are fetched by HTTP range request; every fetched tile is cached under
// artifacts/temp with its SHA-256, and the source ETag and size must match the pin used by
// the Hope build (docs/DATA-PROVENANCE.md). Missing pixels are an error, never filled.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const MRDEM_URL = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif';
export const MRDEM_ETAG = '"1bf055857edce86b1311967c8d88395e-9997"';
export const MRDEM_BYTES = 83854027098;
export const CELL_M = 30;
const TILE = 512;
const NODATA = -32767;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function rangeFetch(start, end, attempt = 0) {
  let response;
  try { response = await fetch(MRDEM_URL, { headers: { Range: `bytes=${start}-${end - 1}` } }); }
  catch (error) { // a dropped connection
    if (attempt >= 5) throw error;
    await new Promise(resolve => setTimeout(resolve, 2000 * 2 ** attempt));
    return rangeFetch(start, end, attempt + 1);
  }
  if (response.status !== 206) {
    if (attempt < 3 && response.status >= 500) return rangeFetch(start, end, attempt + 1);
    throw new Error(`MRDEM range request returned ${response.status}`);
  }
  if (response.headers.get('etag') !== MRDEM_ETAG) throw new Error('MRDEM source ETag changed; review the source before using new pixels');
  const total = Number(response.headers.get('content-range')?.split('/')[1]);
  if (total !== MRDEM_BYTES) throw new Error('MRDEM source size changed');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== end - start) throw new Error('Short MRDEM range response');
  return bytes;
}

/** TIFF LZW (MSB-first codes, early change), as written by GDAL. */
export function lzwDecode(input, expected) {
  const out = new Uint8Array(expected);
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), length = new Int32Array(4096), first = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; length[i] = 1; first[i] = i; }
  let width = 9, next = 258, old = -1, bitPos = 0, o = 0;
  const totalBits = input.length * 8;
  const emit = code => {
    const n = length[code];
    if (o + n > expected) throw new Error('LZW output overflow');
    let c = code;
    for (let k = n - 1; k >= 0; k--) { out[o + k] = suffix[c]; c = prefix[c]; }
    o += n;
  };
  while (bitPos + width <= totalBits) {
    let code = 0;
    for (let k = 0; k < width; k++) {
      const byte = input[(bitPos + k) >> 3];
      code = (code << 1) | ((byte >> (7 - ((bitPos + k) & 7))) & 1);
    }
    bitPos += width;
    if (code === 256) { width = 9; next = 258; old = -1; continue; }
    if (code === 257) break;
    if (old === -1) { emit(code); old = code; continue; }
    if (code < next) {
      emit(code);
      if (next < 4096) { prefix[next] = old; suffix[next] = first[code]; length[next] = length[old] + 1; first[next] = first[old]; next++; }
    } else {
      if (next < 4096) { prefix[next] = old; suffix[next] = first[old]; length[next] = length[old] + 1; first[next] = first[old]; next++; }
      emit(code);
    }
    old = code;
    if (next + 1 >= (1 << width) && width < 12) width++;
  }
  if (o !== expected) throw new Error(`LZW decoded ${o} of ${expected} bytes`);
  return out;
}

function readIfd(head) {
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (dv.getUint16(0, true) !== 0x4949 || dv.getUint16(2, true) !== 43) throw new Error('Expected a little-endian BigTIFF');
  const offset = Number(dv.getBigUint64(8, true)), count = Number(dv.getBigUint64(offset, true));
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const p = offset + 8 + i * 20, tag = dv.getUint16(p, true), type = dv.getUint16(p + 2, true), n = Number(dv.getBigUint64(p + 4, true));
    tags.set(tag, { type, n, inline: p + 12 });
  }
  const scalar = tag => {
    const t = tags.get(tag);
    if (t.type === 3) return dv.getUint16(t.inline, true);
    if (t.type === 4) return dv.getUint32(t.inline, true);
    throw new Error('Unexpected TIFF tag type ' + tag);
  };
  const doubles = tag => {
    const t = tags.get(tag), at = Number(dv.getBigUint64(t.inline, true));
    return Array.from({ length: t.n }, (_, i) => dv.getFloat64(at + i * 8, true));
  };
  const at = tag => ({ offset: Number(dv.getBigUint64(tags.get(tag).inline, true)), n: tags.get(tag).n });
  return {
    width: scalar(256), height: scalar(257), bits: scalar(258), compression: scalar(259), predictor: scalar(317),
    tileWidth: scalar(322), tileHeight: scalar(323), format: scalar(339),
    scale: doubles(33550), tie: doubles(33922), offsets: at(324), counts: at(325),
  };
}

export class Mrdem {
  static async open(cacheRoot) {
    const folder = join(cacheRoot, sha256(MRDEM_URL + '\n' + MRDEM_ETAG).slice(0, 16));
    await mkdir(join(folder, 'tiles'), { recursive: true });
    const cached = async (name, start, end) => {
      const path = join(folder, name);
      if (existsSync(path)) return new Uint8Array(await readFile(path));
      const bytes = await rangeFetch(start, end);
      // Several builds may share the cache: each writes its own part file, and the first one in place wins.
      const part = `${path}.${process.pid}.part`;
      await writeFile(part, bytes);
      try { await rename(part, path); } catch (error) { await rm(part, { force: true }); if (!existsSync(path)) throw error; }
      return bytes;
    };
    const head = await cached('head.bin', 0, 16384);
    const ifd = readIfd(head);
    if (ifd.compression !== 5 || ifd.predictor !== 1 || ifd.bits !== 32 || ifd.format !== 3 || ifd.tileWidth !== TILE || ifd.tileHeight !== TILE ||
        ifd.scale[0] !== CELL_M || ifd.scale[1] !== CELL_M) throw new Error('Unexpected MRDEM raster layout');
    const offsets = await cached('offsets.bin', ifd.offsets.offset, ifd.offsets.offset + ifd.offsets.n * 8);
    const counts = await cached('counts.bin', ifd.counts.offset, ifd.counts.offset + ifd.counts.n * 4);
    return new Mrdem(folder, ifd, cached, new BigUint64Array(offsets.buffer.slice(offsets.byteOffset, offsets.byteOffset + offsets.byteLength)),
      new Uint32Array(counts.buffer.slice(counts.byteOffset, counts.byteOffset + counts.byteLength)));
  }

  constructor(folder, ifd, cached, offsets, counts) {
    this.folder = folder; this.ifd = ifd; this.cached = cached; this.offsets = offsets; this.counts = counts;
    this.x0 = ifd.tie[3]; this.y0 = ifd.tie[4];
    this.tilesAcross = Math.ceil(ifd.width / TILE);
    this.tiles = new Map();
    /** Source tiles read, with compressed and decoded SHA-256, for the provenance ledger. */
    this.ledger = new Map();
  }

  tileKey(row, col) { return row * this.tilesAcross + col; }

  /** Fetch (or read from cache) and decode the listed source tiles, a few at a time. */
  async prefetch(keys, parallel = 6) {
    const queue = [...new Set(keys)].filter(key => !this.tiles.has(key));
    const worker = async () => {
      while (queue.length) {
        const key = queue.shift();
        const start = Number(this.offsets[key]), count = this.counts[key];
        if (!count) throw new Error(`MRDEM tile ${key} is empty`);
        const raw = await this.cached(join('tiles', `${key}.lzw`), start, start + count);
        const decoded = lzwDecode(raw, TILE * TILE * 4);
        const pixels = new Float32Array(decoded.buffer, decoded.byteOffset, TILE * TILE);
        this.tiles.set(key, pixels);
        const row = Math.floor(key / this.tilesAcross), col = key % this.tilesAcross;
        this.ledger.set(key, { row, column: col, byteOffset: start, bytes: count, compressedSha256: sha256(raw), pixelSha256: sha256(new Uint8Array(pixels.buffer)) });
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
  }

  /** Source tile keys covering pixel rows/columns. */
  tileOf(row, col) { return this.tileKey(Math.floor(row / TILE), Math.floor(col / TILE)); }

  /** Native pixel (row, column) value, CGVD2013 orthometric metres. */
  pixel(row, col) {
    const tile = this.tiles.get(this.tileOf(row, col));
    if (!tile) throw new Error(`MRDEM pixel ${row}:${col} was not prefetched`);
    const value = tile[(row % TILE) * TILE + (col % TILE)];
    if (!Number.isFinite(value) || value <= NODATA + 1) throw new Error(`No MRDEM ground at pixel ${row}:${col}`);
    return value;
  }

  /** Pixel-centre coordinates of a native pixel in EPSG:3979. */
  centre(row, col) { return [this.x0 + (col + .5) * CELL_M, this.y0 - (row + .5) * CELL_M]; }

  /** Fractional pixel position of an EPSG:3979 point (pixel centres are integers). */
  pixelAt(x, y) { return [(this.y0 - y) / CELL_M - .5, (x - this.x0) / CELL_M - .5]; }

  /** Bilinear CGVD2013 height at an EPSG:3979 point. */
  sample(x, y) {
    const [r, c] = this.pixelAt(x, y), ri = Math.floor(r), ci = Math.floor(c), v = r - ri, u = c - ci;
    return (1 - v) * ((1 - u) * this.pixel(ri, ci) + u * this.pixel(ri, ci + 1)) + v * ((1 - u) * this.pixel(ri + 1, ci) + u * this.pixel(ri + 1, ci + 1));
  }
}

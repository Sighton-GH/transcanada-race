import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { gunzipSync, inflateSync } from 'node:zlib';
/** One file of heights over longitude and latitude. West and north are the place of its first height. */
export interface Raster {
  west: number;
  north: number;
  dx: number;
  dy: number;
  cols: number;
  rows: number;
  values: Float32Array;
}
function lzw(input: Buffer) {
  const out: number[] = [];
  let table: number[][] = [], bits = 9, buffer = 0, have = 0, previous: number[] | undefined;
  const reset = () => {
    table = Array.from({ length: 258 }, (_, i) => [i]);
    bits = 9;
    previous = undefined;
  };
  reset();
  for (const byte of input) {
    buffer = buffer << 8 | byte;
    have += 8;
    while (have >= bits) {
      const code = buffer >>> have - bits & (1 << bits) - 1;
      have -= bits;
      buffer &= (1 << have) - 1;
      if (code === 257)
        return Buffer.from(out);
      if (code === 256) {
        reset();
        continue;
      }
      const entry = table[code] ?? [...previous!, previous![0]];
      for (const v of entry)
        out.push(v);
      if (previous)
        table.push([...previous, entry[0]]);
      previous = entry;
      bits = table.length >= 2047 ? 12 : table.length >= 1023 ? 11 : table.length >= 511 ? 10 : 9;
    }
  }
  return Buffer.from(out);
}
/** A GeoTIFF in longitude and latitude, as Copernicus, ALOS and SRTM are given out: whole numbers or floats, in strips or tiles. */
export function geotiff(b: Buffer, name = 'GeoTIFF'): Raster {
  const little = b.toString('latin1', 0, 2) === 'II', u16 = (i: number) => little ? b.readUInt16LE(i) : b.readUInt16BE(i), u32 = (i: number) => little ? b.readUInt32LE(i) : b.readUInt32BE(i);
  const f64 = (i: number) => little ? b.readDoubleLE(i) : b.readDoubleBE(i);
  if (u16(2) !== 42)
    throw Error(name + ' is no plain GeoTIFF. Convert it with gdal_translate -co BIGTIFF=NO');
  const tags = new Map<number, number[]>(), first = u32(4), size: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
  for (let i = 0; i < u16(first); i++) {
    const at = first + 2 + 12 * i, type = u16(at + 2), n = u32(at + 4), width = size[type];
    if (!width)
      continue;
    const start = width * n > 4 ? u32(at + 8) : at + 8;
    tags.set(u16(at), Array.from({ length: n }, (_, j) => type === 3 ? u16(start + 2 * j) : type === 4 ? u32(start + 4 * j) : type === 12 ? f64(start + 8 * j) : b[start + j]));
  }
  const one = (tag: number, otherwise?: number) => {
    const v = tags.get(tag)?.[0] ?? otherwise;
    if (v == null)
      throw Error(name + ' lacks tag ' + tag);
    return v;
  };
  const keys = tags.get(34735) ?? [], key = (id: number) => {
    for (let i = 4; i < keys.length; i += 4)
      if (keys[i] === id)
        return keys[i + 3];
  };
  if (key(1024) !== 2)
    throw Error(name + ' is not in longitude and latitude. Convert it first: gdalwarp -t_srs EPSG:4326 ' + name + ' heights.tif');
  const cols = one(256), rows = one(257), bits = one(258, 1), format = one(339, 1), predictor = one(317, 1), compression = one(259, 1), bytes = bits / 8;
  const tiled = tags.has(322), w = tiled ? one(322) : cols, h = tiled ? one(323) : one(278, rows), offsets = tags.get(tiled ? 324 : 273)!, counts = tags.get(tiled ? 325 : 279)!;
  if (one(277, 1) !== 1 || ![1, 5, 8, 32946].includes(compression) || !(format === 3 && (bits === 32 || bits === 64) || format < 3 && (bits === 16 || bits === 32)))
    throw Error(name + ' has a form that is not read here. Convert it with gdal_translate -ot Float32 -co COMPRESS=DEFLATE');
  const nodata = Number(String.fromCharCode(...(tags.get(42113) ?? []).filter(Boolean)) || NaN), values = new Float32Array(cols * rows).fill(NaN), across = Math.ceil(cols / w);
  for (const [k, offset] of offsets.entries()) {
    const packed = b.subarray(offset, offset + counts[k]);
    const raw = Buffer.from(compression === 1 ? packed : compression === 5 ? lzw(packed) : inflateSync(packed)), left = k % across * w, top = Math.floor(k / across) * h;
    for (let y = 0; y < h && top + y < rows; y++) {
      const line = raw.subarray(y * w * bytes, (y + 1) * w * bytes);
      let order = little;
      if (predictor === 3) {
        // The bytes of a line are stored in planes, highest first, each as the difference to the byte before it.
        for (let i = 1; i < line.length; i++)
          line[i] = line[i] + line[i - 1];
        const planes = Buffer.from(line);
        for (let x = 0; x < w; x++)
          for (let j = 0; j < bytes; j++)
            line[x * bytes + j] = planes[j * w + x];
        order = false;
      }
      const read = (i: number) => format === 3 ? bits === 32 ? order ? line.readFloatLE(i) : line.readFloatBE(i) : order ? line.readDoubleLE(i) : line.readDoubleBE(i) :
        bits === 16 ? format === 2 ? order ? line.readInt16LE(i) : line.readInt16BE(i) : order ? line.readUInt16LE(i) : line.readUInt16BE(i) : format === 2 ? order ? line.readInt32LE(i) : line.readInt32BE(i) : order ? line.readUInt32LE(i) : line.readUInt32BE(i);
      let sum = 0;
      for (let x = 0; x < w; x++) {
        let v = read(x * bytes);
        if (predictor === 2)
          v = sum = bits === 16 ? format === 2 ? sum + v << 16 >> 16 : sum + v & 65535 : sum + v | 0;
        if (left + x < cols && v !== nodata && v > -12000)
          values[(top + y) * cols + left + x] = v;
      }
    }
  }
  const [dx, dy] = tags.get(33550)!, [px, py, , west, north] = tags.get(33922)!, half = key(1025) === 2 ? 0 : .5;
  return { west: west + (half - px) * dx, north: north - (half - py) * dy, dx, dy, cols, rows, values: format === 3 ? values : even(values, cols) };
}
/** Whole metres make steps on flat land. The land between them is smooth again, and no height moves by more than what rounding took. */
function even(values: Float32Array, cols: number) {
  const n = values.length;
  let now = values;
  for (let k = 0; k < 24; k++) {
    const next = now.slice();
    for (let i = cols; i < n - cols; i++) {
      const mean = (now[i - 1] + now[i + 1] + now[i - cols] + now[i + cols]) / 4;
      if (Number.isFinite(mean))
        next[i] = Math.min(values[i] + .5, Math.max(values[i] - .5, mean));
    }
    now = next;
  }
  return now;
}
function hgt(b: Buffer, name: string): Raster {
  const m = /([NS])(\d\d)([EW])(\d{3})/i.exec(name), side = Math.sqrt(b.length / 2);
  if (!m || !Number.isInteger(side))
    throw Error(name + ' should be named after its corner, like N49W122.hgt');
  const lat = Number(m[2]) * (/s/i.test(m[1]) ? -1 : 1), lon = Number(m[4]) * (/w/i.test(m[3]) ? -1 : 1), values = new Float32Array(side * side);
  for (let i = 0; i < values.length; i++) {
    const v = b.readInt16BE(2 * i);
    values[i] = v < -12000 ? NaN : v;
  }
  return { west: lon, north: lat + 1, dx: 1 / (side - 1), dy: 1 / (side - 1), cols: side, rows: side, values: even(values, side) };
}
function asc(s: string, name: string): Raster {
  const head: Record<string, number> = {}, line = /^\s*([a-z_]+)\s+(\S+)\s*\n/i;
  let rest = s;
  for (let m = line.exec(rest); m; m = line.exec(rest)) {
    head[m[1].toLowerCase()] = Number(m[2]);
    rest = rest.slice(m[0].length);
  }
  const { ncols: cols, nrows: rows, cellsize: d } = head, half = head.xllcorner == null ? 0 : d / 2;
  const values = Float32Array.from(rest.trim().split(/\s+/), v => Number(v) === head.nodata_value ? NaN : Number(v));
  if (!(cols * rows === values.length && d < 1))
    throw Error(name + ' should be a grid in degrees with ' + cols + ' by ' + rows + ' heights');
  return { west: (head.xllcenter ?? head.xllcorner) + half, north: (head.yllcenter ?? head.yllcorner) + half + (rows - 1) * d, dx: d, dy: d, cols, rows, values };
}
export function readHeights(path: string): Raster {
  const file = readFileSync(path), b = path.endsWith('.gz') ? gunzipSync(file) : file, name = basename(path).replace(/\.gz$/, '');
  return /\.hgt$/i.test(name) ? hgt(b, name) : /\.asc$/i.test(name) ? asc(b.toString('latin1'), name) : geotiff(b, name);
}
/** The height at a place from the first file that has it. */
export function heightAt(list: Raster[], lon: number, lat: number) {
  for (const r of list) {
    const u = (lon - r.west) / r.dx, v = (r.north - lat) / r.dy, i = Math.floor(u), j = Math.floor(v);
    // Files that lie side by side leave a gap of one step between their outer heights.
    if (u < -1 || v < -1 || u > r.cols || v > r.rows)
      continue;
    let sum = 0, total = 0;
    for (const [x, y, w] of [[i, j, (1 - u + i) * (1 - v + j)], [i + 1, j, (u - i) * (1 - v + j)], [i, j + 1, (1 - u + i) * (v - j)], [i + 1, j + 1, (u - i) * (v - j)]]) {
      const z = x >= 0 && y >= 0 && x < r.cols && y < r.rows ? r.values[y * r.cols + x] : NaN;
      if (Number.isFinite(z)) {
        sum += z * w;
        total += w;
      }
    }
    if (total > .001)
      return sum / total;
  }
  return NaN;
}

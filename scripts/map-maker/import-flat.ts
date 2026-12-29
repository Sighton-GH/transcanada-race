import type { Props } from './types.ts';
import { covers } from './types.ts';
export function npy(b: Buffer) {
  if (b.subarray(0, 6).toString('latin1') !== '\x93NUMPY')
    throw Error('Expected a NumPy grid');
  const start = b[6] === 1 ? 10 : 12, end = start + (start === 10 ? b.readUInt16LE(8) : b.readUInt32LE(8));
  const header = b.toString('latin1', start, end), type = /descr['"]:\s*['"]([<|=>]\w+)/.exec(header)?.[1];
  const dims = /shape['"]:\s*\((\d+),\s*(\d+)/.exec(header);
  if (!dims || !type || /fortran_order['"]:\s*True/.test(header))
    throw Error('Use a row-major 2D array');
  const rows = +dims[1], cols = +dims[2], view = new DataView(b.buffer, b.byteOffset + end, b.length - end);
  const little = type[0] !== '>', width = Number(type.slice(2));
  if (view.byteLength !== rows * cols * width)
    throw Error('Wrong grid size');
  const values = Float32Array.from({ length: rows * cols }, (_, i) => {
    switch (type.slice(1)) {
      case 'f4': return view.getFloat32(i * 4, little);
      case 'f8': return view.getFloat64(i * 8, little);
      case 'i2': return view.getInt16(i * 2, little);
      case 'u1': return view.getUint8(i);
      default: throw Error('Unsupported grid type ' + type);
    }
  });
  return { rows, cols, values };
}
export function flat(table: Props, read: (path: string) => Buffer) {
  const json = (path: string) => JSON.parse(read(path).toString());
  const layers: Record<string, Props[]> = {}, unknown: string[] = [];
  for (const r of table.layers) {
    const out = layers[r.layer] ??= [];
    for (const f of json(r.file).features) {
      if (r.shape && r.shape !== f.geometry?.type) {
        unknown.push(r.file + ' skipped ' + f.geometry?.type);
        continue;
      }
      const p = { ...f.properties, ...r.set };
      const where = r.file + ' ' + (p.id ?? f.id ?? out.length);
      for (const source of Object.values(r.fields ?? {}))
        if (!Object.hasOwn(f.properties ?? {}, String(source)))
          unknown.push(where + ' missing ' + source);
      for (const [key, field] of Object.entries(r.fields ?? {}))
        p[key] = f.properties?.[String(field)];
      for (const key in r.words) {
        if (!Object.hasOwn(r.words[key], p[key]) && key !== 'cover')
          unknown.push(where + ' ' + key + ' ' + p[key]);
        p[key] = r.words[key][p[key]] ?? p[key];
      }
      if (r.layer === 'cover' && !covers.includes(p.cover))
        unknown.push(where + ' cover ' + p.cover);
      out.push({ ...f, properties: p });
    }
  }
  const grids = table.grids.map((r: Props) => {
    const h = json(r.header), cell = h[r.cell ?? 'cell'], half = r.corner ? cell / 2 : 0;
    const grid = npy(read(r.file));
    if (h.rows != null && h.rows !== grid.rows || h.cols != null && h.cols !== grid.cols)
      throw Error(r.file + ' shape disagrees with header');
    if (r.order === 'south-first') {
      const source = grid.values.slice();
      for (let i = 0; i < grid.rows; i++)
        grid.values.set(source.subarray(i * grid.cols, (i + 1) * grid.cols), (grid.rows - i - 1) * grid.cols);
    }
    if (r.legend && grid.values.some(v => v < 0 || v > 255 || !Number.isInteger(v)))
      throw Error(r.file + ' has cover codes outside 0–255');
    return {
      ...grid, nodata: r.nodata, cell, west: h[r.west ?? 'west'] + half, north: h[r.north ?? 'north'] - half, legend: r.legend
    };
  });
  return { layers, grids, unknown, road: table.road, licences: table.licences ?? ['Owner supplied'] };
}

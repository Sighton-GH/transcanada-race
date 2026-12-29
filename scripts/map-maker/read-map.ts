import { project } from './globe.ts';
import { npy } from './import-flat.ts';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Atlas, Props, Grid, XY } from './types.ts';
export function features(layer: string, data: Props, m: Atlas) {
  for (const [i, f] of data.features.entries()) {
    const p = f.properties ?? {}, id = String(p.id ?? f.id ?? layer + '-' + i);
    let serial = 0;
    function add(g: Props) {
      if (!g || g.type === 'GeometryCollection') {
        m.notes.push({ level: 'note', where: id, what: 'Mixed or empty shape', why: 'Separate each shape into its own record' });
        g?.geometries?.forEach(add);
        return;
      }
      if (g.type.startsWith('Multi')) {
        for (const coordinates of g.coordinates)
          add({ type: g.type.slice(5), coordinates });
        return;
      }
      const path: XY[] = g.type === 'Point' ? [g.coordinates] : g.type === 'Polygon' ? g.coordinates[0] : g.coordinates;
      if (!path?.length || path.some(a => !Number.isFinite(a[0]) || !Number.isFinite(a[1])))
        throw Error(id + ' needs numeric coordinates');
      const holes: XY[][] = g.type === 'Polygon' ? g.coordinates.slice(1) : [];
      if (holes.some(r => r.some(a => !Number.isFinite(a[0]) || !Number.isFinite(a[1]))))
        throw Error(id + ' has an invalid inner ring');
      m.features.push({ layer, id: serial ? id + '-' + serial : id, p, shape: g.type, path, holes });
      serial++;
    }
    add(f.geometry);
  }
}
export function readMap(folder: string): Atlas {
  const root = realpathSync(folder);
  const file = (p: string) => {
    const q = realpathSync(resolve(root, p));
    if (!q.startsWith(root + sep))
      throw Error('Keep files inside map folder');
    return q;
  };
  const json = (p: string) => JSON.parse(readFileSync(file(p), 'utf8'));
  const meta = json('map.json'), m: Atlas = { meta, features: [], styles: [], grids: [], cover: [], notes: [] };
  for (const [layer, path] of Object.entries(meta.layers ?? {}))
    features(layer, json(String(path)), m);
  for (const kind of ['ground', 'cover'])
    for (const path of meta[kind] ?? []) {
      const h = json(path), binary = h.file ?? path.replace(/\.json$/, '.bin'), raw = readFileSync(file(binary));
      const array = binary.endsWith('.npy') ? npy(raw) : undefined;
      if (array && (array.rows !== h.rows || array.cols !== h.cols))
        throw Error(path + ' has incorrect array dimensions');
      const data = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
      const g: Grid = { ...h, values: array?.values ?? (kind === 'cover' ? new Uint8Array(data) : new Float32Array(data)) };
      if (!(Number.isInteger(g.rows) && Number.isInteger(g.cols) && Number.isFinite(g.cell) && g.cell > 0 && (g.dy ?? g.cell) > 0 && g.rows > 0 && g.cols > 0 && Number.isFinite(g.west + g.north)) || g.values.length !== g.rows * g.cols || h.order && h.order !== 'north-first' || h.unit && h.unit !== 'm')
        throw Error(path + ' needs metres, north-first rows and matching dimensions');
      (kind === 'cover' ? m.cover : m.grids).push(g);
    }
  m.grids.sort((a, b) => a.cell - b.cell);
  if (meta.styles)
    for (const f of readdirSync(file(meta.styles)).sort())
      if (f.endsWith('.json')) {
        const s = json(meta.styles + '/' + f);
        if (s.outline)
          s.ring = json(s.outline).features[0].geometry.coordinates[0];
        m.styles.push(s);
      }
  return project(m);
}

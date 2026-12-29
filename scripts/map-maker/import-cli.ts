import { forward, unproject } from './projection.ts';
import { readHeights, heightAt, type Raster } from './heights.ts';
import { existsSync, readFileSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { flat } from './import-flat.ts';
import { osm } from './import-osm.ts';
import type { XY, Props } from './types.ts';
/** The heights over a rectangle round the road, in the flat metres of the map. A wide step takes the mean of the land it covers. */
function survey(files: Raster[], path: XY[], origin: { lat: number; lon: number }, cell: number, beside: number, count: number) {
  const x = path.map(p => p[0]), y = path.map(p => p[1]), min = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), max = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
  const west = Math.floor((min(x) - beside) / cell) * cell, north = Math.ceil((max(y) + beside) / cell) * cell, cols = Math.ceil((max(x) + beside - west) / cell) + 1, rows = Math.ceil((north - min(y) + beside) / cell) + 1;
  const values = new Float32Array(cols * rows);
  for (let i = 0; i < values.length; i++) {
    let sum = 0, n = 0;
    for (let k = 0; k < count * count; k++) {
      const p = unproject(west + (i % cols + ((k % count + .5) / count - .5)) * cell, north - (Math.floor(i / cols) + (Math.floor(k / count) + .5) / count - .5) * cell, origin), z = heightAt(files, p.lon, p.lat);
      if (Number.isFinite(z)) {
        sum += z;
        n++;
      }
    }
    values[i] = n ? sum / n : -9999;
  }
  return { cols, rows, west, north, cell, nodata: -9999, values };
}
export function importMap(kind: string, flag: (k: string) => string | undefined) {
  const need = (k: string) => {
    const v = flag(k);
    if (!v)
      throw Error('Supply --' + k);
    return v;
  };
  const out = resolve('node_modules/.cache/maps', need('out'));
  if (!/^[\w-]+$/.test(need('out')))
    throw Error('Use a simple output name');
  if (existsSync(join(out, 'map.json')))
    throw Error(out + ' is there already. Choose another --out');
  function save(file: string, v: unknown) { writeFileSync(join(out, file), Buffer.isBuffer(v) ? v : JSON.stringify(v)); }
  const frame: Props = { kind: 'flat', unit: 'm', axes: 'east-north' };
  function real() {
    const point = (k: string) => need(k).split(',').map(Number) as XY;
    const from = point('from'), to = point('to'), lon = (from[0] + to[0]) / 2, lat = (from[1] + to[1]) / 2;
    Object.assign(frame, { lon, lat, sunLatitude: lat });
    const result = osm(readFileSync(need('osm'), 'utf8'), need('ref'), from, to, ([x, y]) => forward(x, y, { lat, lon }));
    result.licences.push(need('licence'));
    const files = need('dem').split(',').map(p => readHeights(resolve(p))), path = result.layers.roads.at(-1)!.geometry.coordinates as XY[], beside = 1000 * Number(flag('beside') ?? 8);
    const fine = Math.max(10, Math.round(files[0].dy * 111200));
    return { ...result, grids: [survey(files, path, { lat, lon }, fine, beside, 1), survey(files, path, { lat, lon }, Math.max(250, 4 * fine), 40000, 5)] };
  }
  const root = realpathSync(flag('input') ?? '.');
  const result = kind === 'import-flat' ? flat(JSON.parse(readFileSync(need('table'), 'utf8')), f => {
    const path = realpathSync(resolve(root, f));
    if (!path.startsWith(root + sep))
      throw Error('Outside input');
    return readFileSync(path);
  }) : real();
  mkdirSync(out, { recursive: true });
  const layers: Props = {}, ground: string[] = [], cover: string[] = [];
  for (const [key, features] of Object.entries(result.layers)) {
    if (!/^[\w-]+$/.test(key))
      throw Error('Invalid layer');
    save(layers[key] = key + '.geojson', { type: 'FeatureCollection', features });
  }
  result.grids.forEach(({ values, ...g }: Props, i: number) => {
    const file = 'grid' + i;
    if (values)
      save(file + '.bin', Buffer.from(g.legend ? Uint8Array.from(values) : new Uint8Array(values.buffer)));
    save(file + '.json', g);
    (g.legend ? cover : ground).push(file + '.json');
  });
  save('unknown.json', result.unknown);
  save('map.json', {
    schema: 'tcr-map/1', id: need('out'), private: true, frame, ground, cover, layers, licences: result.licences, seed: 1, build: [{ road: result.road }], choices: {}
  });
  console.log(out);
}

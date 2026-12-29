import { choices } from './trials.ts';
import { readFileSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { flat } from './import-flat.ts';
import { osm, elements } from './import-osm.ts';
import type { XY, Props } from './types.ts';
export function importMap(kind: string, flag: (k: string) => string | undefined) {
  const need = (k: string) => { const v = flag(k); if (!v)
    throw Error('Supply --' + k); return v; };
  const out = resolve('node_modules/.cache/maps', need('out'));
  if (!/^[\w-]+$/.test(need('out')))
    throw Error('Use a simple output name');
  mkdirSync(resolve(out, '..'), { recursive: true });
  mkdirSync(out);
  function save(file: string, v: unknown) { writeFileSync(join(out, file), Buffer.isBuffer(v) ? v : JSON.stringify(v)); }
  const frame: Props = { kind: 'flat', unit: 'm', axes: 'east-north' };
  function real() {
    const point = (k: string) => need(k).split(',').map(Number) as XY;
    const from = point('from'), to = point('to'), lon = (from[0] + to[0]) / 2, lat = (from[1] + to[1]) / 2;
    Object.assign(frame, { lon, lat, sunLatitude: lat });
    const crs = '+proj=aeqd +datum=WGS84 +lat_0=' + lat + ' +lon_0=' + lon + ' +units=m';
    const data = readFileSync(need('osm'), 'utf8');
    // Project all nodes in one batch with the same CRS as the raster.
    const coords: XY[] = [from, to];
    for (const e of elements(data))
      if (e.type === 'node')
        coords.push([+e.lon, +e.lat]);
    const projected = execFileSync('gdaltransform', ['-s_srs', 'EPSG:4326', '-t_srs', crs], { input: coords.map(a => a.join(' ')).join('\n') + '\n', maxBuffer: 512e6 }).toString().trim().split('\n');
    const xy = new Map(coords.map((q, i) => [String(q), projected[i].split(' ').slice(0, 2).map(Number) as XY]));
    const result = osm(data, need('ref'), from, to, p => xy.get(String(p))!, choices(flag('try')).osm);
    result.licences.push(need('licence'));
    const path = join(out, 'dem.bin');
    execFileSync('gdalwarp', [
      '-of', 'ENVI', '-ot', 'Float32', '-t_srs', crs, '-r', 'bilinear', '-dstnodata', '-9999', ...need('dem').split(',').map(s => resolve(s)), path
    ]);
    const { size, geoTransform: t } = JSON.parse(execFileSync('gdalinfo', ['-json', path]).toString());
    return {
      ...result, grids: [
        { cols: size[0], rows: size[1], west: t[0] + t[1] / 2, north: t[3] + t[5] / 2, cell: t[1], dy: -t[5], nodata: -9999, file: 'dem.bin' }
      ]
    };
  }
  const root = realpathSync(flag('input') ?? '.');
  const result = kind === 'import-flat' ? flat(JSON.parse(readFileSync(need('table'), 'utf8')), f => {
    const path = realpathSync(resolve(root, f));
    if (!path.startsWith(root + sep))
      throw Error('Outside input');
    return readFileSync(path);
  }) : real();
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

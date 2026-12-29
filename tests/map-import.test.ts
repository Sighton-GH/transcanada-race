import { expect, it } from 'vitest';
import type { Props } from '../scripts/map-maker/types.ts';
import { elements } from '../scripts/map-maker/import-osm.ts';
import { npy } from '../scripts/map-maker/import-flat.ts';
it('reads tagged XML', () => expect(elements('<node id="2"><tag k="place" v="town"/></node>')[0].tags.place).toBe('town'));
it('rejects corrupt arrays', () => expect(() => npy(Buffer.alloc(10))).toThrow());
import { osm } from '../scripts/map-maker/import-osm.ts';
it('keeps branches and respects one way streets', () => {
  const data = JSON.stringify({
    elements: [0, 1, 2].map(id => ({ id, type: 'node', lon: id, lat: 0 } as unknown)).concat([{ type: 'way', id: 4, nodes: [0, 1, 2], tags: { ref: 'X', highway: 'motorway' } }])
  });
  expect(osm(data, 'X', [0, 0], [1, 0], p => p).layers.streets).toHaveLength(1);
  expect(() => osm(data, 'X', [1, 0], [0, 0], p => p)).toThrow();
});
import { relations } from '../scripts/map-maker/osm-relations.ts';
import { metricSpeed } from '../scripts/map-maker/osm-path.ts';
it('joins river banks with reversed segments and preserves holes', () => {
  const list = [
    { type: 'way', id: 1, nodes: [1, 2, 3] }, { type: 'way', id: 2, nodes: [1, 4, 3] }, { type: 'way', id: 3, nodes: [5, 6, 7, 5] },
    {
      type: 'relation', id: 4, tags: { type: 'multipolygon', natural: 'water' }, members: [1, 2, 3].map(ref => ({ type: 'way', ref, role: ref === 3 ? 'inner' : 'outer' }))
    }
  ];
  const layers = { water: [] as Props[] };
  relations(list, new Map([['1', [0, 0]], ['2', [10, 0]], ['3', [10, 10]], ['4', [0, 10]], ['5', [1, 1]], ['6', [2, 1]], ['7', [2, 2]]]), layers, [], '');
  expect(layers.water[0].geometry.coordinates).toHaveLength(2);
  expect(metricSpeed('50 mph')).toBe(80);
});
const way = (id: number, nodes: number[], tags: Record<string, string>) => ({ type: 'way', id, nodes, tags });
const place = (id: number, lon: number, lat: number) => ({ type: 'node', id, lon, lat });
it('makes one road of the two halves of a divided one and sets its crossings on it', () => {
  const data = JSON.stringify({ elements: [
    place(1, 0, 0), place(2, 1000, 0), place(3, 2000, 0), place(4, 2000, 30), place(5, 1000, 30), place(6, 0, 30),
    place(7, 1000, -300), place(8, 1000, 400), place(9, 1500, -200), place(10, 1500, -40), place(11, 1500, 70), place(12, 1500, 300), place(13, 500, -200), place(14, 500, 200),
    way(20, [1, 2, 3], { highway: 'trunk', ref: 'TCH 1', oneway: 'yes', lanes: '2', maxspeed: '90' }), way(21, [4, 5, 6], { highway: 'trunk', ref: 'TCH 1', oneway: 'yes', lanes: '2' }),
    way(22, [7, 2, 5, 8], { highway: 'secondary', name: 'Main Street' }),
    way(23, [9, 10], { highway: 'residential' }), way(24, [10, 11], { highway: 'residential', bridge: 'yes', layer: '1' }), way(25, [11, 12], { highway: 'residential' }), way(26, [13, 14], { highway: 'footway' })
  ] });
  const { layers, unknown } = osm(data, '1', [0, 0], [2000, 0], p => p), road = layers.roads[0];
  expect(road.properties).toMatchObject({ class: 'national', lanesEachWay: 2, speedKmh: 90 });
  expect(road.geometry.coordinates.every((p: number[]) => Math.abs(p[1] - 15) < .1)).toBe(true);
  expect(layers.streets).toHaveLength(2);
  expect(layers.streets.find(f => f.properties.name)!.geometry.coordinates).toContainEqual([1000, 15]);
  expect(layers.crossings.map(f => [f.properties.kind, ...f.geometry.coordinates]).sort()).toEqual([['level', 1000, 15], ['under', 1500, 15]]);
  expect(unknown).toContain('1 left out: highway=footway');
});
it('passes over a gap in the numbering but not along a short cut', () => {
  const data = JSON.stringify({ elements: [
    place(1, 0, 0), place(2, 1000, 900), place(3, 1100, 900), place(4, 2000, 0),
    way(20, [1, 2], { highway: 'primary', ref: '7' }), way(21, [2, 3], { highway: 'primary' }), way(22, [3, 4], { highway: 'primary', ref: '7' }), way(23, [1, 4], { highway: 'primary' })
  ] });
  expect(osm(data, '7', [0, 0], [2000, 0], p => p).layers.roads[0].geometry.coordinates).toHaveLength(4);
});
import { geotiff, heightAt, readHeights } from '../scripts/map-maker/heights.ts';
import { deflateSync } from 'node:zlib';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
/** A GeoTIFF of 3 by 2 heights, as floats in planes or as whole numbers. */
function tiff(heights: number[], floats: boolean, model = 2) {
  const bytes = floats ? 4 : 2, rows = [0, 1].map(j => {
    const line = Buffer.alloc(3 * bytes), v = heights.slice(3 * j, 3 * j + 3);
    if (floats) {
      const big = Buffer.alloc(12);
      v.forEach((h, i) => big.writeFloatBE(h, 4 * i));
      for (let i = 0; i < 12; i++)
        line[(i % 4) * 3 + (i >> 2)] = big[i];
      for (let i = 11; i; i--)
        line[i] -= line[i - 1];
    }
    else
      v.forEach((h, i) => line.writeInt16LE(h - (i ? v[i - 1] : 0), 2 * i));
    return line;
  });
  const data = deflateSync(Buffer.concat(rows)), head = 8 + 2 + 13 * 12 + 4, extra = Buffer.alloc(72);
  [.1, .1, 0, 0, 0, 0, 10, 50, 0].forEach((v, i) => extra.writeDoubleLE(v, 8 * i));
  const keys = Buffer.alloc(16);
  [1, 1, 0, 1, 1024, 0, 1, model].forEach((v, i) => keys.writeUInt16LE(v, 2 * i));
  const b = Buffer.alloc(head);
  b.write('II');
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(8, 4);
  b.writeUInt16LE(13, 8);
  [[256, 3, 1, 3], [257, 3, 1, 2], [258, 3, 1, 8 * bytes], [259, 3, 1, 8], [273, 4, 1, head + 88], [277, 3, 1, 1], [278, 3, 1, 2], [279, 4, 1, data.length], [317, 3, 1, floats ? 3 : 2], [339, 3, 1, floats ? 3 : 2], [33550, 12, 3, head], [33922, 12, 6, head + 24], [34735, 3, 8, head + 72]].forEach(([tag, type, n, value], i) => {
    const at = 10 + 12 * i;
    b.writeUInt16LE(tag, at);
    b.writeUInt16LE(type, at + 2);
    b.writeUInt32LE(n, at + 4);
    if (type === 3 && n === 1)
      b.writeUInt16LE(value, at + 8);
    else
      b.writeUInt32LE(value, at + 8);
  });
  return Buffer.concat([b, extra, keys, data]);
}
it('reads heights from GeoTIFF, hgt and asc files without another program', () => {
  const heights = [100.5, 200.25, 300, -4, 0, 7.75], r = geotiff(tiff(heights, true));
  expect(Array.from(r.values)).toEqual(heights);
  expect(heightAt([r], 10.05, 49.95)).toBeCloseTo(100.5, 3);
  expect(heightAt([r], 10.1, 49.95)).toBeCloseTo(150.375, 3);
  expect(geotiff(tiff([1, 2, 3, 40, 50, 60], false)).values[4]).toBe(50);
  expect(() => geotiff(tiff(heights, true, 1), 'utm.tif')).toThrow('gdalwarp');
  const folder = mkdtempSync(join(tmpdir(), 'heights-')), hgt = Buffer.alloc(18);
  [10, 20, 30, 40, 50, 60, 70, 80, -32768].forEach((v, i) => hgt.writeInt16BE(v, 2 * i));
  writeFileSync(join(folder, 'N49W122.hgt'), hgt);
  const h = readHeights(join(folder, 'N49W122.hgt'));
  expect(heightAt([h], -122, 50)).toBe(10);
  expect(heightAt([h], -121.5, 49.5)).toBeCloseTo(50, 0);
  writeFileSync(join(folder, 'a.asc'), 'ncols 2\nnrows 2\nxllcorner 5\nyllcorner 6\ncellsize 0.5\nNODATA_value -9999\n1 2\n3 -9999\n');
  expect(heightAt([readHeights(join(folder, 'a.asc'))], 5.25, 6.75)).toBe(1);
});

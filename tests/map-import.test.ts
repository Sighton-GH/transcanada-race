import { expect, it } from 'vitest';
import { elements } from '../scripts/map-maker/import-osm.ts';
import { npy } from '../scripts/map-maker/import-flat.ts';
it('reads tagged XML', () => expect(elements('<node id="2"><tag k="place" v="town"/></node>')[0].tags.place).toBe('town'));
it('rejects corrupt arrays', () => expect(() => npy(Buffer.alloc(10))).toThrow());
import { osm } from '../scripts/map-maker/import-osm.ts';
it.each(['a', 'b'])('keeps branches and respects one way streets %s', mode => {
  const data = JSON.stringify({
    elements: [0, 1, 2].map(id => ({ id, type: 'node', lon: id, lat: 0 } as unknown)).concat([{ type: 'way', id: 4, nodes: [0, 1, 2], tags: { ref: 'X', highway: 'motorway' } }])
  });
  expect(osm(data, 'X', [0, 0], [1, 0], p => p, mode).layers.streets).toHaveLength(1);
  expect(() => osm(data, 'X', [1, 0], [0, 0], p => p, mode)).toThrow();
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
  const layers = { water: [] as any[] };
  relations(list, new Map([['1', [0, 0]], ['2', [10, 0]], ['3', [10, 10]], ['4', [0, 10]], ['5', [1, 1]], ['6', [2, 1]], ['7', [2, 2]]]), layers, [], '');
  expect(layers.water[0].geometry.coordinates).toHaveLength(2);
  expect(metricSpeed('50 mph')).toBe(80);
});

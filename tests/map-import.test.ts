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

/* The map asset is versioned and the decoder accepts two versions: version 1, which every
 * asset built before the water rings existed, and version 2, which carries them. A browser
 * holding a cached version 1 asset must still draw a map, and an unknown version must be
 * refused rather than half-decoded. */
import { describe, expect, it } from 'vitest';
import { MinimapData, ROAD_CLASSES } from '../src/ui/minimap-data';

const base = {
  id: 'fixture', quantum: 1e-5, bbox: [-123.2, 49.1, -122.8, 49.5] as [number, number, number, number],
  roadClasses: [...ROAD_CLASSES], attribution: ['Fixture attribution'],
  // One two-point road in class 0, one square area with its label, one place.
  roads: [[0, 0, 0, 100, 0, 0, 100, 100]],
  areas: [{ id: 'a', name: 'Fixture', kind: 'municipal', official: 'Fixture', label: [0, 0], rings: [[0, 0, 100, 0, 100, 100, 0, 100]] }],
  places: [{ name: 'Fixture', at: [50, 50] }],
};

describe('map asset versions', () => {
  it('reads a version 1 asset, which carries no water at all', () => {
    const data = new MinimapData({ ...base, schemaVersion: 1 });
    expect(data.water).toEqual([]);
    expect(data.roadCount).toBe(1);
    expect(data.places.map(place => place.name)).toEqual(['Fixture']);
  });
  it('reads a version 2 asset and keeps its water rings', () => {
    const data = new MinimapData({ ...base, schemaVersion: 2, water: [[0, 0, 60, 0, 60, 60, 0, 60]] });
    expect(data.water).toHaveLength(1);
    expect(data.water[0]!.rings).toHaveLength(1);
    expect([...data.water[0]!.box].every(Number.isFinite)).toBe(true);
  });
  it('refuses a version it does not know rather than decoding part of it', () => {
    expect(() => new MinimapData({ ...base, schemaVersion: 3 } as unknown as ConstructorParameters<typeof MinimapData>[0])).toThrow('Invalid map data');
  });
});

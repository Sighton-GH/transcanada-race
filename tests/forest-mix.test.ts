import { describe, expect, it } from 'vitest';
import { drawnSpecies, forestMix, forestZones, formOf, FOREST_FORMS, FOREST_HEIGHT_M, FOREST_SPECIES, pickFrom, ZONE_MIX, type ForestPlace } from '../src/world/forest-mix';

const PLACES: Record<string, ForestPlace> = {
  'Horseshoe Bay': { lon: -123.27, lat: 49.37, heightM: 60 }, Chilliwack: { lon: -121.95, lat: 49.14, heightM: 20 }, Hope: { lon: -121.44, lat: 49.38, heightM: 50 },
  'Boston Bar': { lon: -121.44, lat: 49.87, heightM: 160 }, Lytton: { lon: -121.58, lat: 50.27, heightM: 230 }, 'Cache Creek': { lon: -121.32, lat: 50.81, heightM: 460 },
  'Kamloops valley floor': { lon: -120.33, lat: 50.67, heightM: 350 }, 'above Kamloops': { lon: -120.4, lat: 50.65, heightM: 950 },
  'Three Valley Gap': { lon: -118.47, lat: 50.93, heightM: 500 }, 'Rogers Pass': { lon: -117.52, lat: 51.3, heightM: 1330 }, 'Kicking Horse Pass': { lon: -116.28, lat: 51.45, heightM: 1627 }, Banff: { lon: -115.57, lat: 51.18, heightM: 1390 },
};
const top = (place: ForestPlace, n = 3) => Object.entries(forestMix(place)).sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);

describe('which trees grow where', () => {
  it('shares every place out between the zones, and every mix adds up', () => {
    for (let lon = -123.4; lon <= -115.4; lon += .11) for (const lat of [49.2, 49.6, 50.1, 50.8, 51.3]) for (const heightM of [0, 400, 800, 1200, 1700, 2100]) {
      const zones = Object.values(forestZones({ lon, lat, heightM })); expect(zones.every(z => z >= 0)).toBe(true); expect(zones.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
      for (const wet of [0, .5, 1]) expect(Object.values(forestMix({ lon, lat, heightM, wet })).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    }
  });
  it('follows the forest zones of the highway', () => {
    expect(top(PLACES['Horseshoe Bay']!)).toEqual(['western-hemlock', 'douglas-fir', 'western-red-cedar']); expect(top(PLACES.Hope!)).toContain('western-red-cedar');
    expect(top(PLACES['Boston Bar']!, 1)).toEqual(['douglas-fir']); expect(top(PLACES['Kamloops valley floor']!, 1)).toEqual(['big-sagebrush']); expect(top(PLACES['Cache Creek']!, 2)).toContain('ponderosa-pine');
    expect(top(PLACES['above Kamloops']!, 1)).toEqual(['douglas-fir']); expect(top(PLACES['Three Valley Gap']!, 2).sort()).toEqual(['western-hemlock', 'western-red-cedar']);
    expect(top(PLACES['Rogers Pass']!, 2).sort()).toEqual(['engelmann-spruce', 'subalpine-fir']); expect(top(PLACES['Kicking Horse Pass']!, 2).sort()).toEqual(['engelmann-spruce', 'subalpine-fir']); expect(top(PLACES.Banff!, 1)).toEqual(['lodgepole-pine']);
  });
  it('keeps kinds out of where they do not grow', () => {
    for (const name of ['Kamloops valley floor', 'Cache Creek', 'Banff', 'Rogers Pass']) expect(forestMix(PLACES[name]!)['bigleaf-maple'] ?? 0, name).toBeLessThan(.001);
    for (const name of ['Horseshoe Bay', 'Chilliwack', 'Rogers Pass', 'Banff']) for (const kind of ['ponderosa-pine', 'big-sagebrush'] as const) expect(forestMix(PLACES[name]!)[kind] ?? 0, name).toBeLessThan(.001);
    expect(Object.entries(PLACES).filter(([, p]) => (forestMix(p)['western-larch'] ?? 0) > .005).map(e => e[0])).toEqual(['Three Valley Gap']);
  });
  it('puts cottonwood, willow and alder on wet ground', () => {
    for (const [name, place] of Object.entries(PLACES)) if (place.heightM < 1300) { const wet = forestMix({ ...place, wet: 1 }); expect((wet['black-cottonwood'] ?? 0) + (wet.willow ?? 0) + (wet['red-alder'] ?? 0), name).toBeGreaterThan(.3); }
  });
  it('draws a planted tree as one of the same build, and never moves shelter-belt poplars or sage', () => {
    const mix = forestMix(PLACES['Three Valley Gap']!);
    for (let i = 0; i < 200; i++) {
      const u = (i * .618) % 1, v = (i * .381) % 1; expect(drawnSpecies('lombardy-poplar', mix, u, v)).toBe('lombardy-poplar');
      expect(['big-sagebrush', 'vine-maple', 'willow', 'paper-birch', 'trembling-aspen', 'black-cottonwood']).not.toContain(drawnSpecies('douglas-fir', mix, u, v)); expect(['paper-birch', 'trembling-aspen', 'red-alder', 'snag']).toContain(drawnSpecies('red-alder', mix, u, v));
    }
  });
  it('has a model for every species at every height', () => {
    for (const species of FOREST_SPECIES) { expect(FOREST_FORMS[species].length).toBeGreaterThan(0); const [low, high] = FOREST_HEIGHT_M[species]; expect(high).toBeGreaterThan(low); for (const h of [1, low, high, 60]) for (const u of [0, .5, .999]) expect(formOf(species, h, u)).toBeTypeOf('string'); }
    for (const mix of Object.values(ZONE_MIX)) for (const key of Object.keys(mix)) expect(FOREST_SPECIES).toContain(key);
    expect(pickFrom({}, .5)).toBeNull(); expect(formOf('douglas-fir', 8, .5)).toBe('young-douglas-fir');
  });
});

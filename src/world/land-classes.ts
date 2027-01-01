import {regionEndsKm,regionNames} from './generated/region-ends.ts';
/**
 * What can lie on the land beside the highway, and what each kind is painted as. Shared by the
 * offline compiler (scripts/surroundings/build-surroundings.mjs) and the game, so the numbers in a
 * land cell mean the same in both. Append new kinds; never renumber.
 */
export const LAND = {
  none: 0, water: 1, wetland: 2, wood: 3, broadleafWood: 4, coniferWood: 5, scrub: 6, grassland: 7, pasture: 8, field: 9, orchard: 10, vineyard: 11, greenhouses: 12,
  farmyard: 13, lawn: 14, residential: 15, commercial: 16, industrial: 17, parking: 18, bare: 19, sand: 20, rock: 21, glacier: 22, airfield: 23, civic: 24, nursery: 25, railyard: 26, pitch: 27,
  // Only in the map of what the ground is used for (land-use.ts), never in a land cell.
  street: 28, rail: 29,
} as const;
export type LandClass = typeof LAND[keyof typeof LAND];

export const REGIONS = ['north-shore', 'metro', 'valley', 'valley-east', 'canyon', 'thompson-canyon', 'dry-thompson', 'shuswap', 'monashee', 'selkirk', 'columbia', 'rockies'] as const;
export type Region = typeof REGIONS[number];
/** Where each region ends, in kilometres of the whole race (docs/SURROUNDINGS.md says why). */
const REGION_ENDS_KM: readonly number[] = [...regionEndsKm, Infinity];
export function regionAt(raceM: number): Region { return regionNames[REGION_ENDS_KM.findIndex(km => raceM / 1000 < km)] as Region; }

/** What grows on a field. */
export const CROPS = ['hay', 'cut-hay', 'corn', 'blueberry', 'raspberry', 'vegetables', 'soil', 'alfalfa', 'grain', 'nursery', 'orchard', 'vineyard', 'cranberry'] as const;
export type Crop = typeof CROPS[number];

/** Shares of the crops on farmland by region, where the map does not name the crop (docs/SURROUNDINGS.md, modelled on the regional agriculture described there). */
export const REGION_CROPS: Readonly<Record<Region, Partial<Record<Crop, number>>>> = {
  'north-shore': { hay: 1 }, metro: { hay: 3, vegetables: 2, blueberry: 2, soil: 1 },
  valley: { hay: 5, 'cut-hay': 2, corn: 4, blueberry: 5, raspberry: 2, vegetables: 2, soil: 1, nursery: 1 },
  'valley-east': { hay: 6, 'cut-hay': 3, corn: 3, soil: 1, blueberry: 1 },
  canyon: { hay: 3, 'cut-hay': 1 }, 'thompson-canyon': { alfalfa: 5, 'cut-hay': 2, hay: 2, vegetables: 1 }, 'dry-thompson': { alfalfa: 6, 'cut-hay': 3, hay: 2, corn: 1, grain: 1 },
  shuswap: { hay: 5, 'cut-hay': 3, alfalfa: 2, corn: 3, grain: 1, soil: 1 }, monashee: { hay: 4, 'cut-hay': 2 }, selkirk: { hay: 1 }, columbia: { hay: 5, 'cut-hay': 2, alfalfa: 1 }, rockies: { hay: 1 },
};

export const STREETS = { major: 0, minor: 1, service: 2, track: 3 } as const;
/** Half width of the pavement or gravel of a street by kind, when the map gives neither width nor lanes. */
export const STREET_HALF_WIDTH_M: readonly number[] = [5, 3.8, 2.6, 1.7];

/** Single things that stand on the land. */
export const THINGS = { silo: 0, tank: 1, waterTower: 2, chimney: 3, mast: 4, pylon: 5, tree: 6, lamp: 7, station: 8, hydrant:9, bin:10, bus:11, stop:12, signal:13, crossing:14, bench:15, play:16, pitch:17, school:18, yard:19, port:20, mill:21, pit:22, plant:23, park:24 } as const;
/** Optional sixth field for a mapped industrial thing. Traffic signals keep their separate timed fields. */
export const THING_STYLE = { clarifier: 1 } as const;
/** Fences and walls beside the road that the map shows. */
export const BARRIERS = { chainLink: 0, railFence: 1, boardFence: 2, noiseWall: 3, retainingWall: 4, wall: 5, hedge: 6 } as const;

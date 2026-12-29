import type {Season} from '../../race/types'
import type {Crop} from '../land-classes'
export const REGIONS = ['north-shore', 'metro', 'valley', 'valley-east', 'canyon', 'thompson-canyon', 'dry-thompson', 'shuswap', 'monashee', 'selkirk', 'columbia', 'rockies'] as const;
export type Region = typeof REGIONS[number];
export const REGION_CROPS: Readonly<Record<Region, Partial<Record<Crop, number>>>> = {
  'north-shore': { hay: 1 }, metro: { hay: 3, vegetables: 2, blueberry: 2, soil: 1 },
  valley: { hay: 5, 'cut-hay': 2, corn: 4, blueberry: 5, raspberry: 2, vegetables: 2, soil: 1, nursery: 1 },
  'valley-east': { hay: 6, 'cut-hay': 3, corn: 3, soil: 1, blueberry: 1 },
  canyon: { hay: 3, 'cut-hay': 1 }, 'thompson-canyon': { alfalfa: 5, 'cut-hay': 2, hay: 2, vegetables: 1 }, 'dry-thompson': { alfalfa: 6, 'cut-hay': 3, hay: 2, corn: 1, grain: 1 },
  shuswap: { hay: 5, 'cut-hay': 3, alfalfa: 2, corn: 3, grain: 1, soil: 1 }, monashee: { hay: 4, 'cut-hay': 2 }, selkirk: { hay: 1 }, columbia: { hay: 5, 'cut-hay': 2, alfalfa: 1 }, rockies: { hay: 1 },
};

interface Climate {
  /** Usual afternoon temperature by season, degrees C. */
  readonly temperatureC: Readonly<Record<Season, number>>;
  /** Shares of the weather by season: clear, rain or snow, fog. Whether it rains or snows follows from the temperature. */
  readonly shares: Readonly<Record<Season, readonly [clear: number, wet: number, fog: number]>>;
  /** How hard it rains or snows here, against the wettest. */
  readonly fall: number;
  readonly windMps: readonly [number, number];
}
const c = (spring: number, summer: number, autumn: number, winter: number) => ({ spring, summer, autumn, winter }), s = (spring: Share, summer: Share, autumn: Share, winter: Share) => ({ spring, summer, autumn, winter });
type Share = readonly [number, number, number];
export const CLIMATE: Readonly<Record<Region, Climate>> = {
  'north-shore': { temperatureC: c(12, 22, 11, 4), shares: s([4, 5, .6], [8, 2, .4], [3, 6, 1.2], [2.5, 6, 1]), fall: 1, windMps: [1, 7] },
  metro: { temperatureC: c(13, 23, 12, 5), shares: s([5, 4, .6], [9, 1.5, .4], [4, 5, 1.5], [3, 5, 1.6]), fall: .85, windMps: [1, 7] },
  valley: { temperatureC: c(13, 24, 12, 4), shares: s([5, 4, .5], [9, 1.5, .3], [4, 5, 2], [3, 5, 1.6]), fall: .85, windMps: [1, 8] },
  'valley-east': { temperatureC: c(13, 24, 11, 3), shares: s([4, 5, .6], [8, 2, .3], [3, 6, 1.2], [2.5, 6, 1.2]), fall: 1, windMps: [2, 11] },
  canyon: { temperatureC: c(14, 27, 11, 1), shares: s([5, 4, .6], [9, 1.2, .2], [4, 5, 1.2], [3, 5, 1.2]), fall: .8, windMps: [3, 12] },
  'thompson-canyon': { temperatureC: c(16, 31, 12, -1), shares: s([8, 1.4, .1], [10, .5, 0], [8, 1.6, .5], [6, 2, 1]), fall: .4, windMps: [3, 12] },
  'dry-thompson': { temperatureC: c(14, 29, 10, -3), shares: s([8, 1.5, .1], [10, .7, 0], [7, 1.8, .7], [5, 2.2, 1.6]), fall: .4, windMps: [2, 9] },
  shuswap: { temperatureC: c(13, 26, 9, -3), shares: s([6, 3, .4], [8, 1.8, .1], [5, 3, 1.4], [3, 4, 2]), fall: .7, windMps: [1, 6] },
  monashee: { temperatureC: c(9, 23, 6, -5), shares: s([4, 4.5, .6], [6, 3, .3], [4, 4.5, 1.4], [2.5, 6, 1]), fall: .95, windMps: [1, 6] },
  selkirk: { temperatureC: c(4, 17, 1, -9), shares: s([4, 4.5, .5], [5.5, 3.2, .4], [4, 4.8, .8], [2.5, 6.5, .8]), fall: 1, windMps: [2, 10] },
  columbia: { temperatureC: c(11, 24, 6, -7), shares: s([6, 2.6, .3], [7.5, 2, .1], [6, 2.4, 1.2], [4.5, 3.6, 1.2]), fall: .6, windMps: [1, 7] },
  rockies: { temperatureC: c(6, 19, 3, -10), shares: s([5.5, 3, .2], [7, 2.4, .2], [6, 2.6, .5], [5, 4, .3]), fall: .65, windMps: [2, 12] },
};
export const styles=REGIONS.map(id=>({id,crops:REGION_CROPS[id],climate:CLIMATE[id]}))
export const districts = {
 shore:REGIONS[0], city:REGIONS[1], farms:REGIONS[2], upland:REGIONS[3],
 gorge:REGIONS[4], benches:REGIONS[5], steppe:REGIONS[6], lakes:REGIONS[7],
 interior:REGIONS[8], passes:REGIONS[9], basin:REGIONS[10], alpine:REGIONS[11]
} as const
export const wideGround=/^hwy1-(kamloops-salmon-arm|salmon-arm-revelstoke|revelstoke-golden|golden-banff)/

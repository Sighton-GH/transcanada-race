import { HOPE_HIGHWAY_1_STATIONS } from './hope-highway-1-stations';
import { HWY1_HOPE_CACHE_CREEK_STATIONS } from './hwy1-hope-cache-creek-stations';
import { HWY1_CACHE_CREEK_KAMLOOPS_STATIONS } from './hwy1-cache-creek-kamloops-stations';
import { HWY1_KAMLOOPS_SALMON_ARM_STATIONS } from './hwy1-kamloops-salmon-arm-stations';
import { HWY1_SALMON_ARM_REVELSTOKE_STATIONS } from './hwy1-salmon-arm-revelstoke-stations';
import { HWY1_REVELSTOKE_GOLDEN_STATIONS } from './hwy1-revelstoke-golden-stations';
import { HWY1_GOLDEN_BANFF_STATIONS } from './hwy1-golden-banff-stations';
export const SPECS: readonly import('../fuel-stations').FuelStationSpec[] = [HOPE_HIGHWAY_1_STATIONS, HWY1_HOPE_CACHE_CREEK_STATIONS,
  HWY1_CACHE_CREEK_KAMLOOPS_STATIONS, HWY1_KAMLOOPS_SALMON_ARM_STATIONS, HWY1_SALMON_ARM_REVELSTOKE_STATIONS, HWY1_REVELSTOKE_GOLDEN_STATIONS, HWY1_GOLDEN_BANFF_STATIONS];
export {HOPE_HIGHWAY_1_CORRIDOR as corridorData} from './hope-highway-1';
export {HOPE_HIGHWAY_1_STRUCTURES as structureData} from './hope-highway-1-structures';
export {HIGHWAY_1_SIGNS as surveySigns} from './highway-1-signs';
export {eastDecks} from './east-structures';
export {walls} from './highway-walls';
export {passRoute, sheds} from './pass-structures';
import { HWY1_HOPE_CACHE_CREEK_SCENERY } from './hwy1-hope-cache-creek-scenery';
import { HWY1_CACHE_CREEK_KAMLOOPS_SCENERY } from './hwy1-cache-creek-kamloops-scenery';
import { HWY1_KAMLOOPS_SALMON_ARM_SCENERY } from './hwy1-kamloops-salmon-arm-scenery';
import { HWY1_SALMON_ARM_REVELSTOKE_SCENERY } from './hwy1-salmon-arm-revelstoke-scenery';
import { HWY1_REVELSTOKE_GOLDEN_SCENERY } from './hwy1-revelstoke-golden-scenery';
import { HWY1_GOLDEN_BANFF_SCENERY } from './hwy1-golden-banff-scenery';
export const ROUTE_SCENERY: Readonly<Record<string, import('../scenery-spec').ScenerySpec>> = {
  [HWY1_HOPE_CACHE_CREEK_SCENERY.routeId]: HWY1_HOPE_CACHE_CREEK_SCENERY,
  [HWY1_CACHE_CREEK_KAMLOOPS_SCENERY.routeId]: HWY1_CACHE_CREEK_KAMLOOPS_SCENERY,
  [HWY1_KAMLOOPS_SALMON_ARM_SCENERY.routeId]: HWY1_KAMLOOPS_SALMON_ARM_SCENERY,
  [HWY1_SALMON_ARM_REVELSTOKE_SCENERY.routeId]: HWY1_SALMON_ARM_REVELSTOKE_SCENERY,
  [HWY1_REVELSTOKE_GOLDEN_SCENERY.routeId]: HWY1_REVELSTOKE_GOLDEN_SCENERY,
  [HWY1_GOLDEN_BANFF_SCENERY.routeId]: HWY1_GOLDEN_BANFF_SCENERY,
};
import { HWY1_CACHE_CREEK_KAMLOOPS_VEGETATION } from './hwy1-cache-creek-kamloops-vegetation';
import { HWY1_HOPE_CACHE_CREEK_VEGETATION } from './hwy1-hope-cache-creek-vegetation';
import { HWY1_KAMLOOPS_SALMON_ARM_VEGETATION } from './hwy1-kamloops-salmon-arm-vegetation';
import { HWY1_SALMON_ARM_REVELSTOKE_VEGETATION } from './hwy1-salmon-arm-revelstoke-vegetation';
import { HWY1_REVELSTOKE_GOLDEN_VEGETATION } from './hwy1-revelstoke-golden-vegetation';
import { HWY1_GOLDEN_BANFF_VEGETATION } from './hwy1-golden-banff-vegetation';
export const HWY1_LEG_VEGETATION: Readonly<Record<string, import('../vegetation-spec').VegetationSpec>> = {
  [HWY1_HOPE_CACHE_CREEK_VEGETATION.routeId]: HWY1_HOPE_CACHE_CREEK_VEGETATION,
  [HWY1_CACHE_CREEK_KAMLOOPS_VEGETATION.routeId]: HWY1_CACHE_CREEK_KAMLOOPS_VEGETATION,
  [HWY1_KAMLOOPS_SALMON_ARM_VEGETATION.routeId]: HWY1_KAMLOOPS_SALMON_ARM_VEGETATION,
  [HWY1_SALMON_ARM_REVELSTOKE_VEGETATION.routeId]: HWY1_SALMON_ARM_REVELSTOKE_VEGETATION,
  [HWY1_REVELSTOKE_GOLDEN_VEGETATION.routeId]: HWY1_REVELSTOKE_GOLDEN_VEGETATION,
  [HWY1_GOLDEN_BANFF_VEGETATION.routeId]: HWY1_GOLDEN_BANFF_VEGETATION,
};
import type {SignedExit,RouteShield,SignStatus} from '../road-signs';
const bc = (number: string, direction?: RouteShield['direction']): RouteShield => ({ network: 'bc', number, ...(direction ? { direction } : {}) });

/**
 * Eastbound exits from Horseshoe Bay to Hope (exit 0, at the start line, and the westbound-only,
 * HOV-only and transit-only exits are left out). Legends are this game's short forms.
 */
export const HOPE_EASTBOUND_EXITS: readonly SignedExit[] = [
  { exit: '2', km: 1.84, lines: ['Eagleridge Dr'] },
  { exit: '3', km: 2.21, shields: [bc('99', 'N')], lines: ['Squamish', 'Whistler'] },
  { exit: '4', km: 4.29, lines: ['Woodgreen Dr', 'Headland Dr'] },
  { exit: '7', km: 6.95, lines: ['Westmount Rd'] },
  { exit: '8', km: 8.54, lines: ['Cypress Bowl Rd'] },
  { exit: '10', km: 9.94, lines: ['22 St'] },
  { exit: '11', km: 11.46, lines: ['15 St'] },
  { exit: '13', km: 13.15, shields: [bc('99', 'S')], lines: ['Taylor Way', 'Vancouver'] },
  { exit: '14', km: 14.59, lines: ['Capilano Rd', 'Grouse Mountain'] },
  { exit: '17', km: 16.75, lines: ['Westview Dr'] },
  { exit: '18', km: 17.92, lines: ['Lonsdale Ave'] },
  { exit: '19', km: 19.40, lines: ['Lynn Valley Rd'] },
  { exit: '21', km: 21.37, lines: ['Mountain Hwy'] },
  { exit: '22', km: 22.17, lines: ['Mt Seymour Pkwy', 'Lillooet Rd'] },
  { exit: '23', km: 22.88, lines: ['Main St', 'Dollarton Hwy'] },
  { exit: '25', km: 25.03, lines: ['McGill St'] },
  { exit: '26', km: 26.32, lines: ['Hastings St'] },
  { exit: '27', km: 27.06, lines: ['1 Ave', 'Rupert St'] },
  { exit: '28', km: 28.02, lines: ['Boundary Rd'] },
  { exit: '29', km: 29.64, lines: ['Willingdon Ave'] },
  { exit: '32', km: 32.26, lines: ['Sprott St'] },
  { exit: '33', km: 33.11, lines: ['Kensington Ave', 'Canada Way'] },
  { exit: '37', km: 37.38, lines: ['Gaglardi Way', 'SFU'] },
  { exit: '40', km: 40.55, lines: ['Brunette Ave', 'New Westminster'] },
  { exit: '44', km: 43.68, shields: [bc('7')], lines: ['Lougheed Hwy', 'Coquitlam'] },
  { exit: '48', km: 48.26, lines: ['152 St', 'Surrey City Centre'] },
  { exit: '50', km: 50.10, lines: ['160 St', '104 Ave'] },
  { exit: '53', km: 53.47, shields: [bc('15', 'S'), bc('17', 'W')], lines: ['176 St', 'USA · Delta'] },
  { exit: '57', km: 56.79, lines: ['192 St'] },
  { exit: '58', km: 58.62, lines: ['200 St', 'Langley City Centre'] },
  { exit: '61', km: 62.12, lines: ['216 St'] },
  { exit: '66', km: 65.73, shields: [bc('10', 'W')], lines: ['232 St', 'Fort Langley'] },
  { exit: '73', km: 73.25, shields: [bc('13', 'S')], lines: ['264 St', 'Aldergrove'] },
  { exit: '83', km: 82.89, lines: ['Mt Lehman Rd', 'Fraser Hwy'] },
  { exit: '87', km: 86.65, lines: ['Clearbrook Rd'] },
  { exit: '90', km: 90.21, lines: ['McCallum Rd'] },
  { exit: '92', km: 92.96, shields: [bc('11')], lines: ['Sumas Way', 'Mission · USA'] },
  { exit: '95', km: 95.51, lines: ['Whatcom Rd'] },
  { exit: '99', km: 98.98, lines: ['Cole Rd'] },
  { exit: '104', km: 104.52, lines: ['No 3 Rd', 'Yarrow · Cultus Lake'] },
  { exit: '109', km: 110.16, lines: ['Yale Rd W', 'Chilliwack'] },
  { exit: '116', km: 116.05, lines: ['Lickman Rd'] },
  { exit: '118', km: 118.19, lines: ['Evans Rd'] },
  { exit: '119', km: 119.36, lines: ['Vedder Rd', 'Sardis'] },
  { exit: '120', km: 119.9, lines: ['Young Rd', 'Chilliwack Airport'] },
  { exit: '123', km: 122.79, lines: ['Prest Rd', 'Rosedale'] },
  { exit: '129', km: 129.21, lines: ['Annis Rd'] },
  { exit: '135', km: 135.29, shields: [bc('9', 'N')], lines: ['Agassiz', 'Harrison Hot Springs'] },
  { exit: '138', km: 138.07, lines: ['Popkum Rd', 'Bridal Falls'] },
  { exit: '146', km: 146.35, lines: ['Herrling Island'] },
  { exit: '151', km: 151.54, lines: ['Peters Rd'] },
  { exit: '153', km: 153.72, lines: ['Laidlaw Rd', 'Jones Lake'] },
  { exit: '160', km: 160.09, lines: ['Hunter Creek Rd', 'St Elmo Rd'] },
  { exit: '165', km: 164.76, lines: ['Flood-Hope Rd', 'Hope'] },
  { exit: '168', km: 167.98, lines: ['Flood-Hope Rd'] },
  { exit: '170', km: 170.36, shields: [{ network: 'tch', number: '1', direction: 'N' }], lines: ['Hope', 'Cache Creek'] },
];

/**
 * Kilometre of the exit list against route chainage, from features both share. Between anchors
 * the offset is interpolated (it grows from about 225 m on the North Shore to 300 m east of the
 * Port Mann bridge, where the list and the NRN centreline measure the long bridges differently).
 */
export const KM_ANCHORS: readonly (readonly [number, number])[] = [
  [0, 0], [23.09, 22865], [24.42, 24196], [25.39, 25120], [26.13, 25844], [44.89, 44564], [46.91, 46631], [65.73, 65430], [171, 170700],
];
/** Posted limits for eastbound traffic on the Hope drive: [from chainage, km/h, status]. */
export const HOPE_SPEED_ZONES: readonly (readonly [number, number, SignStatus])[] = [
  [100, 60, 'sourced'], [580, 80, 'sourced'], [5300, 90, 'sourced'], // Horseshoe Bay and West Vancouver (inventory)
  [13900, 80, 'sourced'], // North Shore 80 km/h zone (news reports)
  [20880, 70, 'sourced'], // the Cut, down to the Ironworkers bridge (inventory)
  [24300, 90, 'modelled'], // Vancouver and Burnaby, after the Ironworkers bridge
  [48740, 100, 'sourced'], // Surrey to Hope (inventory)
];
export const OVERHEAD_UNTIL_M=62500;
export const defaultSpeed=90;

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

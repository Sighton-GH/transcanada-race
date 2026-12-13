import { carriagewayWidthForLanes } from './carriageway';
import { HOPE_HIGHWAY_1_CORRIDOR } from './generated/hope-highway-1';

export type { LaneSection } from './corridor-spec';

export const HOPE_ROUTE_ID = HOPE_HIGHWAY_1_CORRIDOR.routeId;
/** Highway 1 is never narrower than two full lanes each way between Horseshoe Bay and Hope. */
export const MIN_DIVIDED_LANES = HOPE_HIGHWAY_1_CORRIDOR.minLanesEachWay;
/** Lane additions and drops are spread over this length, like a painted taper. */
export const LANE_TAPER_M = HOPE_HIGHWAY_1_CORRIDOR.laneTaperM;

/**
 * Sections where the National Road Network width under-counts Highway 1's lanes each way,
 * with the evidence for each. Generated from tools/corridor/hope-highway-1.json (see
 * docs/CORRIDOR-TOOLS.md); everywhere else the NRN width is kept, which already gives two
 * lanes (Upper Levels, Fraser Valley) or three (Horseshoe Bay, Ironworkers bridge,
 * Abbotsford) each way. Chainages are metres along nrn-bc-hope-offline-v1.
 */
export const HOPE_LANE_SECTIONS = HOPE_HIGHWAY_1_CORRIDOR.laneSections;

/** True where the corridor file leaves out the other direction's carriageway. */
export function hopeOppositeExcluded(chainage: number): boolean {
  return HOPE_HIGHWAY_1_CORRIDOR.opposite.exclusions.some(e => chainage >= e.fromM && chainage <= e.toM);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Width of one carriageway at a chainage, from the source width and the checked lane sections. */
export function hopeCarriagewayWidth(chainage: number, sourceWidthM: number): number {
  let width = Math.max(sourceWidthM, carriagewayWidthForLanes(MIN_DIVIDED_LANES) + .2);
  for (const section of HOPE_LANE_SECTIONS) {
    const weight = clamp01((chainage - section.fromM + LANE_TAPER_M / 2) / LANE_TAPER_M) * clamp01((section.toM + LANE_TAPER_M / 2 - chainage) / LANE_TAPER_M);
    if (weight > 0) width += (carriagewayWidthForLanes(section.lanes) - width) * weight;
  }
  return width;
}

/** Applies the checked lane counts to the Hope route's samples in place. */
export function applyHopeLaneSections(points: { chainage: number; width: number }[]): void {
  for (const point of points) point.width = hopeCarriagewayWidth(point.chainage, point.width);
}

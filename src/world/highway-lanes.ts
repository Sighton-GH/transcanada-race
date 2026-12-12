import { carriagewayWidthForLanes } from './carriageway';

export const HOPE_ROUTE_ID = 'nrn-bc-hope-offline-v1';
/** Highway 1 is never narrower than two full lanes each way between Horseshoe Bay and Hope. */
export const MIN_DIVIDED_LANES = 2;
/** Lane additions and drops are spread over this length, like a painted taper. */
export const LANE_TAPER_M = 180;

export interface LaneSection { fromM: number; toM: number; lanes: number; place: string; evidence: string }

/**
 * Sections where the National Road Network width under-counts Highway 1's lanes each way.
 * Lane counts were checked against OpenStreetMap (© OpenStreetMap contributors, ODbL) and
 * satellite imagery in December 2026. Everywhere else the NRN width is kept, which already
 * gives two lanes (Upper Levels, Fraser Valley) or three (Horseshoe Bay, Ironworkers bridge,
 * Abbotsford) each way. Chainages are metres along nrn-bc-hope-offline-v1.
 */
export const HOPE_LANE_SECTIONS: readonly LaneSection[] = [
  { fromM: 28600, toM: 44560, lanes: 4, place: 'Burnaby, Grandview to Cape Horn', evidence: 'OSM way 1276122679 at Sprott St: 4 through lanes plus an exit lane, HOV lane on the left' },
  { fromM: 44560, toM: 46600, lanes: 5, place: 'Port Mann Bridge', evidence: 'Five lanes each way on the bridge' },
  { fromM: 46600, toM: 63450, lanes: 4, place: 'Surrey and Langley to 216 Street', evidence: 'OSM way 475249195 in Langley: lanes=4, HOV lane on the left, 100 km/h' },
];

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

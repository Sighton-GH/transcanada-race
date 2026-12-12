/**
 * Lane layout of one direction of a divided freeway. The source data has one
 * carriageway centreline per direction, so the whole paved width carries traffic
 * one way: lanes are listed from the right (slow) lane to the left (passing) lane.
 */
export interface CarriagewayLayout {
  lanes: number; laneWidthM: number;
  /** Lateral offsets (positive is right of travel) of the lane block edges and centres. */
  leftEdgeM: number; rightEdgeM: number; laneCentresM: number[]; dividersM: number[];
}
/** Port Mann Bridge carries five lanes each way. */
export const MAX_DIVIDED_LANES = 5;
/** Carriageway width (lanes plus the narrow paint margins) that carriagewayLayout reads as `lanes` lanes. */
export function carriagewayWidthForLanes(lanes: number): number { return lanes * 3.6 + 1.8; }

/**
 * BC freeway cross-section beyond the lane block: a full-width paved outside shoulder
 * (about 3 m on Highway 1, wide enough to stop a truck), a narrower paved shoulder on the
 * median side up to the concrete barrier, and a strip of gravel rounding past the paint.
 */
export const OUTSIDE_SHOULDER_M = 3.0;
export const INSIDE_SHOULDER_M = 1.2;
export const OUTSIDE_VERGE_M = 1.0;
export const MEDIAN_VERGE_M = .3;
export interface CrossSection extends CarriagewayLayout { pavedLeftM: number; pavedRightM: number; vergeLeftM: number; vergeRightM: number }
export function crossSection(widthM: number): CrossSection {
  const layout = carriagewayLayout(widthM);
  const pavedLeftM = layout.leftEdgeM - INSIDE_SHOULDER_M, pavedRightM = layout.rightEdgeM + OUTSIDE_SHOULDER_M;
  return { ...layout, pavedLeftM, pavedRightM, vergeLeftM: pavedLeftM - MEDIAN_VERGE_M, vergeRightM: pavedRightM + OUTSIDE_VERGE_M };
}
/** Distance beyond half the carriageway width that is still paved shoulder or verge (driving there is not leaving the road). */
export const ROADSIDE_M = OUTSIDE_SHOULDER_M + OUTSIDE_VERGE_M;

export function carriagewayLayout(widthM: number): CarriagewayLayout {
  if (!Number.isFinite(widthM) || widthM <= 0) throw new Error('Invalid carriageway width');
  const lanes = Math.max(2, Math.min(MAX_DIVIDED_LANES, Math.round((widthM - 1.8) / 3.6)));
  const laneWidthM = Math.min(3.7, (widthM - .6) / lanes);
  const spare = Math.max(0, widthM - lanes * laneWidthM);
  // The outside shoulder is wider than the median shoulder.
  const leftEdgeM = -widthM / 2 + spare * .35, rightEdgeM = leftEdgeM + lanes * laneWidthM;
  const laneCentresM = Array.from({ length: lanes }, (_, i) => rightEdgeM - laneWidthM * (i + .5));
  const dividersM = Array.from({ length: lanes - 1 }, (_, i) => rightEdgeM - laneWidthM * (i + 1));
  return { lanes, laneWidthM, leftEdgeM, rightEdgeM, laneCentresM, dividersM };
}

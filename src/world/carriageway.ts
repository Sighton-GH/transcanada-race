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
export function carriagewayLayout(widthM: number): CarriagewayLayout {
  if (!Number.isFinite(widthM) || widthM <= 0) throw new Error('Invalid carriageway width');
  const lanes = Math.max(2, Math.min(4, Math.round((widthM - 1.8) / 3.6)));
  const laneWidthM = Math.min(3.7, (widthM - .6) / lanes);
  const spare = Math.max(0, widthM - lanes * laneWidthM);
  // The outside shoulder is wider than the median shoulder.
  const leftEdgeM = -widthM / 2 + spare * .35, rightEdgeM = leftEdgeM + lanes * laneWidthM;
  const laneCentresM = Array.from({ length: lanes }, (_, i) => rightEdgeM - laneWidthM * (i + .5));
  const dividersM = Array.from({ length: lanes - 1 }, (_, i) => rightEdgeM - laneWidthM * (i + 1));
  return { lanes, laneWidthM, leftEdgeM, rightEdgeM, laneCentresM, dividersM };
}

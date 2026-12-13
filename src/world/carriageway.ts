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
/** Two-way undivided highway (Highway 1 beyond Hope): the paved width carries both
 * directions, with a narrow paved shoulder and a gravel rounding on each side (modelled;
 * the Fraser Canyon has shoulders of about a metre). */
export const UNDIVIDED_SHOULDER_M = 1.0;
export const UNDIVIDED_VERGE_M = .8;
export function undividedSection(widthM: number): CrossSection {
  const layout = carriagewayLayout(widthM), half = widthM / 2;
  return { ...layout, pavedLeftM: -half - UNDIVIDED_SHOULDER_M, pavedRightM: half + UNDIVIDED_SHOULDER_M,
    vergeLeftM: -half - UNDIVIDED_SHOULDER_M - UNDIVIDED_VERGE_M, vergeRightM: half + UNDIVIDED_SHOULDER_M + UNDIVIDED_VERGE_M };
}
/** Lanes of a two-way undivided road from the right: travel-direction lanes first (the extra
 * lane of an odd count is this direction's passing lane, modelled), then the yellow centre
 * line, then the opposing lanes. Offsets are lateral, positive right of travel. */
export interface TwoWayLayout { lanes: number; laneWidthM: number; leftEdgeM: number; rightEdgeM: number; centreLineM: number; dividersM: number[] }
export function twoWayLayout(widthM: number): TwoWayLayout {
  if (!Number.isFinite(widthM) || widthM <= 0) throw new Error('Invalid carriageway width');
  const lanes = Math.max(2, Math.min(6, Math.round((widthM - 1.8) / 3.6)));
  const laneWidthM = Math.min(3.7, (widthM - .6) / lanes), rightEdgeM = lanes * laneWidthM / 2, leftEdgeM = -rightEdgeM;
  const ours = Math.ceil(lanes / 2), centreLineM = rightEdgeM - ours * laneWidthM;
  const dividersM = Array.from({ length: lanes - 1 }, (_, i) => rightEdgeM - laneWidthM * (i + 1)).filter(d => Math.abs(d - centreLineM) > 1e-6);
  return { lanes, laneWidthM, leftEdgeM, rightEdgeM, centreLineM, dividersM };
}
/** Lane centres of a two-way undivided road: this direction's lanes from the right (slow) lane
 * in to the centre line, and the opposing lanes from their slow lane (our left edge) in. */
export function twoWayLaneCentres(widthM: number): { ours: number[]; theirs: number[]; centreLineM: number; laneWidthM: number } {
  const t = twoWayLayout(widthM), mine = Math.ceil(t.lanes / 2);
  return { ours: Array.from({ length: mine }, (_, i) => t.rightEdgeM - t.laneWidthM * (i + .5)),
    theirs: Array.from({ length: t.lanes - mine }, (_, i) => t.leftEdgeM + t.laneWidthM * (i + .5)), centreLineM: t.centreLineM, laneWidthM: t.laneWidthM };
}
/** Concrete median barrier, standing on the median-side verge edge. */
export const MEDIAN_BARRIER_WIDTH_M = .5;
/** Inside paved edge to inside paved edge across the concrete median barrier: a gravel strip
 * each side and the barrier (scripts/corridor-sections.mjs uses the same number). */
export const BARRIER_MEDIAN_GAP_M = 2 * MEDIAN_VERGE_M + MEDIAN_BARRIER_WIDTH_M;
/**
 * The other direction's carriageway, mirrored across the median: same width and lanes, its
 * own median shoulder and a full outside shoulder. `medianGapM` is the median between the
 * two inside paved edges (the concrete barrier's by default; wider for a grass median, see
 * src/world/medians.ts). The source line covers one direction only, so this is modelled.
 */
export interface OppositeCarriageway {
  /** Lateral offset (negative: left of travel) of the mirrored route centreline. */
  centreM: number;
  /** Paved edges and outer verge edge, as lateral offsets from the main route centreline. */
  pavedInnerM: number; pavedOuterM: number; vergeOuterM: number;
}
export function oppositeCarriageway(widthM: number, medianGapM = BARRIER_MEDIAN_GAP_M): OppositeCarriageway {
  const c = crossSection(widthM), mirror = c.pavedLeftM - medianGapM / 2;
  return { centreM: 2 * mirror, pavedInnerM: 2 * mirror - c.pavedLeftM, pavedOuterM: 2 * mirror - c.pavedRightM, vergeOuterM: 2 * mirror - c.vergeRightM };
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

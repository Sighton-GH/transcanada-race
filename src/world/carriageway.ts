/**
 * Lane layout of one direction of a divided freeway. The source data has one
 * carriageway centreline per direction, so the whole paved width carries traffic
 * one way: lanes are listed from the right (slow) lane to the left (passing) lane.
 */
export interface CarriagewayLayout {
  lanes: number; laneWidthM: number;
  /** Lateral offsets (positive is right of travel) of the lane block edges and centres. */
  leftEdgeM: number; rightEdgeM: number; laneCentresM: number[];
  /** Painted lane lines, from the right. */
  dividersM: number[];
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
 * lane of an odd count defaults to this direction unless mapped otherwise), then the yellow centre
 * line, then the opposing lanes. Offsets are lateral, positive right of travel. */
export interface TwoWayLayout { lanes: number; laneWidthM: number; leftEdgeM: number; rightEdgeM: number; centreLineM: number; dividersM: number[] }
export function twoWayLayout(widthM: number, eastExtra = true): TwoWayLayout {
  const { count, from, to, t } = laneCount(widthM, 6), end = (lanes: number, width: number) => {
    const lane = Math.min(3.7, (width - .6) / lanes), right = lanes * lane / 2;
    return { lane, right, left: -right, centre: (eastExtra ? 1 : -1) * (right - Math.ceil(lanes / 2) * lane) };
  };
  const a = end(from.lanes, from.widthM), b = end(to.lanes, to.widthM), mix = (x: number, y: number) => x + (y - x) * t;
  const lane = mix(a.lane, b.lane), rightEdgeM = mix(a.right, b.right), leftEdgeM = mix(a.left, b.left), centreLineM = mix(a.centre, b.centre), dividersM: number[] = [];
  for (let k = 1; rightEdgeM - (centreLineM + lane * k) > NEW_LANE_LINE_M; k++) dividersM.unshift(centreLineM + lane * k);
  for (let k = 1; centreLineM - lane * k - leftEdgeM > NEW_LANE_LINE_M; k++) dividersM.push(centreLineM - lane * k);
  return { lanes: count, laneWidthM: (rightEdgeM - leftEdgeM) / count, leftEdgeM, rightEdgeM, centreLineM, dividersM };
}
/** Lane centres of a two-way undivided road: this direction's lanes from the right (slow) lane
 * in to the centre line, and the opposing lanes from their slow lane (our left edge) in. */
export function twoWayLaneCentres(widthM: number, eastExtra = true): { ours: number[]; theirs: number[]; centreLineM: number; laneWidthM: number } {
  const t = twoWayLayout(widthM, eastExtra), mine = eastExtra ? Math.ceil(t.lanes / 2) : Math.floor(t.lanes / 2), other = t.lanes - mine;
  const own = (t.rightEdgeM - t.centreLineM) / mine, opposing = (t.centreLineM - t.leftEdgeM) / other;
  return { ours: Array.from({ length: mine }, (_, i) => t.rightEdgeM - own * (i + .5)),
    theirs: Array.from({ length: other }, (_, i) => t.leftEdgeM + opposing * (i + .5)), centreLineM: t.centreLineM, laneWidthM: t.laneWidthM };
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

/** A width counts as exactly `n` lanes within this share of a lane of its nominal width; the
 * rest of the way to the next lane count is a taper. */
const LANE_PLATEAU = .1;
/** A new lane gets its dashed line once it is this wide: at the wide end of the taper, as painted. */
const NEW_LANE_LINE_M = 2.9;
/** The lane counts a width lies between, and how far along the taper from one to the other. */
function laneCount(widthM: number, most: number, least = 2): { count: number; from: { lanes: number; widthM: number }; to: { lanes: number; widthM: number }; t: number } {
  if (!Number.isFinite(widthM) || widthM <= 0) throw new Error('Invalid carriageway width');
  const exact = (widthM - 1.8) / 3.6, count = Math.max(least, Math.min(most, Math.round(exact))), below = Math.floor(exact), over = exact - below;
  if (exact <= least || exact >= most || over <= LANE_PLATEAU || over >= 1 - LANE_PLATEAU) return { count, from: { lanes: count, widthM }, to: { lanes: count, widthM }, t: 0 };
  return { count, from: { lanes: below, widthM: carriagewayWidthForLanes(below + LANE_PLATEAU) }, to: { lanes: below + 1, widthM: carriagewayWidthForLanes(below + 1 - LANE_PLATEAU) }, t: (over - LANE_PLATEAU) / (1 - 2 * LANE_PLATEAU) };
}

/**
 * Lines and lanes for a carriageway width. Where a lane is added or dropped the width changes
 * gradually, and so do the edge lines and lane lines: the through lanes keep their lines and the
 * outside lane opens beside them (its own dashed line starts when it is nearly full width).
 */
export function carriagewayLayout(widthM: number): Readonly<CarriagewayLayout> {
  // Every driver asks several times a step, nearly always for the same few widths.
  let known = layouts.get(widthM);
  if (!known) { if(layouts.size>=4096){
    // Evict in rotation so a new taper does not flush all common lane widths.
    for(let n=0;n<64;n++)layouts.delete(layouts.keys().next().value!);
  } layouts.set(widthM, known = layOut(widthM)); }
  return known;
}
const layouts = new Map<number, Readonly<CarriagewayLayout>>();
function layOut(widthM: number): Readonly<CarriagewayLayout> {
  const { count: lanes, from, to, t } = laneCount(widthM, MAX_DIVIDED_LANES, 1);
  // The outside shoulder is wider than the median shoulder.
  const end = (n: number, width: number) => { const lane = Math.min(3.7, (width - .6) / n), left = -width / 2 + Math.max(0, width - n * lane) * .35; return { lane, left, right: left + n * lane }; };
  const a = end(from.lanes, from.widthM), b = end(to.lanes, to.widthM), mix = (x: number, y: number) => x + (y - x) * t;
  const leftEdgeM = mix(a.left, b.left), rightEdgeM = mix(a.right, b.right), laneWidthM = (rightEdgeM - leftEdgeM) / lanes, line = mix(a.lane, b.lane);
  const laneCentresM = Array.from({ length: lanes }, (_, i) => rightEdgeM - laneWidthM * (i + .5)), dividersM: number[] = [];
  for (let k = 1; rightEdgeM - (leftEdgeM + line * k) > NEW_LANE_LINE_M; k++) dividersM.unshift(leftEdgeM + line * k);
  Object.freeze(laneCentresM); Object.freeze(dividersM);
  return Object.freeze({ lanes, laneWidthM, leftEdgeM, rightEdgeM, laneCentresM, dividersM });
}

/** Cross-section where a two-way road opens into a divided one: `share` 0 is the two-way road, 1 the divided carriageway. */
export function openingSection(widthM: number, share: number): Pick<CrossSection, 'leftEdgeM' | 'rightEdgeM' | 'pavedLeftM' | 'pavedRightM' | 'vergeLeftM' | 'vergeRightM'> {
  if (share >= 1) return crossSection(widthM);
  if (share <= 0) return undividedSection(widthM);
  const a = undividedSection(widthM), b = crossSection(widthM), mix = (x: number, y: number) => x + (y - x) * share;
  return { leftEdgeM: mix(a.leftEdgeM, b.leftEdgeM), rightEdgeM: mix(a.rightEdgeM, b.rightEdgeM), pavedLeftM: mix(a.pavedLeftM, b.pavedLeftM), pavedRightM: mix(a.pavedRightM, b.pavedRightM), vergeLeftM: mix(a.vergeLeftM, b.vergeLeftM), vergeRightM: mix(a.vergeRightM, b.vergeRightM) };
}

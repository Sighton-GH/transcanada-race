/**
 * Where a two-way road opens into a divided one on the sections beyond Banff, and closes again.
 *
 * The other direction's carriageway does not start beside the road as a finished one: its traffic
 * leaves the two-way pavement at the centre line and moves out over `openingLengthM`, on pavement
 * that widens to the left. The two carriageways share one surface until there is room for a
 * barrier between them, then the median opens. `share` runs from 0 (the two-way road) to 1 (the
 * finished divided road) and is WorldRoute.dividedShare. Everything here is a function of the
 * road's width, the median gap and that share, so pavement, paint, ground, barriers and traffic
 * agree at every chainage. The older sections keep their own, shorter transition (openingSection).
 */
import { carriagewayLayout, INSIDE_SHOULDER_M, openingSection, oppositeCarriageway, twoWayLaneCentres, twoWayLayout, undividedSection, type OppositeCarriageway } from './carriageway';

const mix = (x: number, y: number, t: number) => x + (y - x) * t;

/** The median opens (and its barrier starts) once this much room lies between the two pavements. */
export const OPENING_NOSE_M = .9;
/** Metres along the road for each metre the other direction's traffic moves sideways. */
export const OPENING_RATE = 18;
export const MIN_OPENING_M = 200;
export const MAX_OPENING_M = 600;

export interface OpeningCarriageway extends OppositeCarriageway {
  /** The two carriageways still share one pavement: no median, no barrier. */
  joined: boolean;
}

/** The other direction's carriageway at a share of the opening. At 1 it is oppositeCarriageway. */
export function openingOpposite(widthM: number, medianGapM: number, share: number): OpeningCarriageway {
  const full = oppositeCarriageway(widthM, medianGapM);
  if (share >= 1) return { ...full, joined: false };
  const t = Math.max(0, share), two = undividedSection(widthM), line = twoWayLayout(widthM), own = openingSection(widthM, t);
  const inner = mix(line.centreLineM + INSIDE_SHOULDER_M, full.pavedInnerM, t), joined = own.pavedLeftM - inner < Math.min(OPENING_NOSE_M, medianGapM - .05);
  return { joined, centreM: mix((line.centreLineM + line.leftEdgeM) / 2, full.centreM, t), pavedInnerM: joined ? own.pavedLeftM : inner,
    pavedOuterM: Math.min(own.pavedLeftM, mix(two.pavedLeftM, full.pavedOuterM, t)), vergeOuterM: Math.min(own.vergeLeftM, mix(two.vergeLeftM, full.vergeOuterM, t)) };
}

/** Lane centres of this direction, slow lane first. Lanes the two-way road does not have run together with its passing lane. */
export function openingOwnLanes(widthM: number, share: number): number[] {
  const full = carriagewayLayout(widthM).laneCentresM;
  if (share >= 1) return full;
  const two = twoWayLaneCentres(widthM).ours;
  return full.map((centre, i) => mix(two[Math.min(i, two.length - 1)]!, centre, Math.max(0, share)));
}
/** Lane centres of the other direction, its slow lane (furthest out) first. */
export function openingOtherLanes(widthM: number, medianGapM: number, share: number): number[] {
  const mirror = oppositeCarriageway(widthM, medianGapM).centreM, full = carriagewayLayout(widthM).laneCentresM.map(centre => mirror - centre);
  if (share >= 1) return full;
  const two = twoWayLaneCentres(widthM).theirs;
  return full.map((centre, i) => mix(two[Math.min(i, two.length - 1)]!, centre, Math.max(0, share)));
}

/** Painted lines of the other direction's carriageway: its yellow median line, its white outside line and its lane
 * lines, in the order of CarriagewayLayout.dividersM (undefined where that lane is still opening). */
export interface OtherLines { median: number; edge: number; dividers: Array<number | undefined> }
export function openingOtherLines(widthM: number, medianGapM: number, share: number, centreHalfM = 0): OtherLines {
  const mirror = oppositeCarriageway(widthM, medianGapM).centreM, one = carriagewayLayout(widthM), two = twoWayLayout(widthM), t = Math.max(0, Math.min(1, share));
  const median = mix(two.centreLineM - centreHalfM, mirror - one.leftEdgeM, t), edge = mix(two.leftEdgeM, mirror - one.rightEdgeM, t);
  // Lane lines keep their place beside the slow lane; one is drawn once the lane inside it is nearly full width.
  const dividers = one.dividersM.map(d => mix(two.leftEdgeM + (one.rightEdgeM - d), mirror - d, t)).map(d => t >= 1 || median - d > 2.9 ? d : undefined);
  return { median, edge, dividers };
}

/** Length of an opening whose divided end has this width and median gap. */
export function openingLengthM(widthM: number, medianGapM: number): number {
  const out = twoWayLaneCentres(widthM).theirs[0]! - openingOtherLanes(widthM, medianGapM, 1)[0]!;
  return Math.max(MIN_OPENING_M, Math.min(MAX_OPENING_M, out * OPENING_RATE));
}
/** Distance inside a span's end over which its width still changes (a lane added or dropped there belongs to the opening). */
export function widthTaperM(widthAt: (inM: number) => number, limitM: number): number {
  const settled = widthAt(limitM);
  let taper = 0;
  for (let d = 0; d < limitM; d += 12) if (Math.abs(widthAt(d) - settled) > .1) taper = d + 12;
  return Math.min(limitM, taper);
}
export const openingEase = (m: number, lengthM: number): number => { const t = Math.max(0, Math.min(1, m / lengthM)); return t * t * (3 - 2 * t); };

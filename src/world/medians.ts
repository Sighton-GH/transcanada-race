/**
 * Median and outside roadside of the Hope drive, by chainage, from the corridor file
 * (tools/corridor/hope-highway-1.json, `medianSections` and `roadsideSections`). Every other
 * route keeps the default: a concrete barrier between the inside shoulders.
 *
 * The median width is measured between the two carriageways' inside paved edges. A section
 * changes it gradually over `medianTaperM` beyond each end, where the next section does not
 * touch it, so the other direction's carriageway eases out and back in instead of stepping.
 */
import { BARRIER_MEDIAN_GAP_M, crossSection, oppositeCarriageway, type OppositeCarriageway } from './carriageway';
import type { MedianSection, MedianSectionKind, RoadsideSection } from './corridor-spec';
import { HOPE_HIGHWAY_1_CORRIDOR } from './generated/hope-highway-1';
import { westboundProfile, widestWestboundGap } from './westbound';
import { sectionChainage, sectionRouteIds } from './route-sections';

export interface MedianProfile {
  /** Inside paved edge to inside paved edge. */
  gapM: number;
  /** Kind of the section the chainage lies in (or tapers towards). */
  kind: MedianSectionKind;
  /** What stands in the median here: the concrete barrier against our inside verge where
   * the median is narrow, otherwise the section's own barrier down the middle. */
  barrier: 'concrete' | 'cable' | 'w-beam' | 'none';
  /** Depth of the grass swale's lowest point below the inside verge edges (0: no swale). */
  swaleDepthM: number;
}

/** Below this width the median is a concrete barrier on the inside verge, as before. */
export const NARROW_MEDIAN_M = 2.2;
/** Where the corridor file lists the concrete barrier, it stands beside our lanes up to this width;
 * a wider median there is open grass. */
export const CONCRETE_MEDIAN_M = 12;
/** A grass median slopes in at about 1:7 from each verge, no deeper than this. */
export const MAX_SWALE_DEPTH_M = .9;
export const SWALE_SLOPE = 1 / 7;
const DEFAULT: MedianProfile = Object.freeze({ gapM: BARRIER_MEDIAN_GAP_M, kind: 'concrete-barrier', barrier: 'concrete', swaleDepthM: 0 });
const HOPE_MAX_MEDIAN_GAP_M = Math.max(BARRIER_MEDIAN_GAP_M,
  ...(HOPE_HIGHWAY_1_CORRIDOR.medianSections ?? []).map(section => section.widthM));

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

interface Corridor { routeId: string; medianTaperM?: number; medianSections?: readonly MedianSection[]; roadsideSections?: readonly RoadsideSection[] }

/** Median of a corridor at a chainage. Exported for tests; the game uses `medianAt`. */
export function medianProfile(corridor: Corridor, chainage: number): MedianProfile {
  const sections = corridor.medianSections ?? [], taper = corridor.medianTaperM ?? 300;
  let best: { weight: number; section: MedianSection } | null = null;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!, before = sections[i - 1], after = sections[i + 1];
    const openStart = !(before && before.toM === s.fromM), openEnd = !(after && after.fromM === s.toM);
    if (chainage < s.fromM - (openStart ? taper : 0) || chainage > s.toM + (openEnd ? taper : 0)) continue;
    const weight = (openStart ? smooth((chainage - s.fromM + taper) / taper) : 1) * (openEnd ? smooth((s.toM + taper - chainage) / taper) : 1);
    if (!best || weight > best.weight) best = { weight, section: s };
  }
  if (!best || best.section.kind === 'concrete-barrier') return DEFAULT;
  const { weight, section } = best, gapM = BARRIER_MEDIAN_GAP_M + (section.widthM - BARRIER_MEDIAN_GAP_M) * weight;
  if (gapM < NARROW_MEDIAN_M) return { gapM, kind: section.kind, barrier: 'concrete', swaleDepthM: 0 };
  const barrier: MedianProfile['barrier'] = section.kind === 'w-beam' ? 'w-beam' : (section.barrier ?? 'none');
  return { gapM, kind: section.kind, barrier, swaleDepthM: Math.min(MAX_SWALE_DEPTH_M, (gapM / 2 - .3) * SWALE_SLOPE) };
}

/** True where a corridor's outside roadside is open: no guardrail except on bridges. */
export function roadsideOpen(corridor: Corridor, chainage: number): boolean {
  return (corridor.roadsideSections ?? []).some(s => s.outside === 'open' && chainage >= s.fromM && chainage <= s.toM);
}

/** Median of a route at a chainage (the default concrete barrier off the Hope drive). */
// A joined race route (src/world/route-sections.ts) looks up the section under the chainage.
export function medianAt(routeId: string, chainage: number): MedianProfile {
  const west = westboundProfile(routeId, chainage);
  const at = sectionChainage(routeId, chainage);
  if (west) {
    // The map gives the width; what stands in the median is still the corridor file's.
    const { gapM } = west, listed = at.routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId ? medianProfile(HOPE_HIGHWAY_1_CORRIDOR, at.chainage) : null;
    if (gapM < NARROW_MEDIAN_M || listed?.kind === 'concrete-barrier' && gapM < CONCRETE_MEDIAN_M) return { ...DEFAULT, gapM };
    const kind = listed && listed.kind !== 'concrete-barrier' ? listed.kind : 'grass';
    const barrier = kind === 'w-beam' ? 'w-beam' : listed?.barrier === 'cable' ? 'cable' : 'none';
    return { gapM, kind, barrier, swaleDepthM: Math.min(MAX_SWALE_DEPTH_M, (gapM / 2 - .3) * SWALE_SLOPE) };
  }
  return at.routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId ? medianProfile(HOPE_HIGHWAY_1_CORRIDOR, at.chainage) : DEFAULT;
}
/** From this median width (verge to verge) on, the two directions are two roads with natural land between them. */
export const APART_M = 36;
/** The land between two such roads, as distances to the left of ours, from six metres off the one's verge to six metres off the other's. */
export function landBetween(route: { readonly id: string; hasOppositeCarriageway(chainage: number): boolean }, chainage: number, widthM: number): readonly [number, number] | undefined {
  const west = route.hasOppositeCarriageway(chainage) ? westboundProfile(route.id, chainage, widthM) : undefined;
  return west && west.gapM > APART_M ? [6 - crossSection(widthM).vergeLeftM, -west.pavedInnerM - 6] : undefined;
}
/** The median's width as the game drew it before the other direction had its own mapped road: for old saves and replays. */
export function mirroredMedianGap(routeId: string, chainage: number): number {
  return routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId ? medianProfile(HOPE_HIGHWAY_1_CORRIDOR, chainage).gapM : BARRIER_MEDIAN_GAP_M;
}
export function maximumMedianGap(routeId: string): number {
  const ids = sectionRouteIds(routeId);
  return Math.max(BARRIER_MEDIAN_GAP_M, ...ids.map(widestWestboundGap), ids.includes(HOPE_HIGHWAY_1_CORRIDOR.routeId) ? HOPE_MAX_MEDIAN_GAP_M : 0);
}
export function outsideOpenAt(routeId: string, chainage: number): boolean {
  const at = sectionChainage(routeId, chainage);
  return at.routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId && roadsideOpen(HOPE_HIGHWAY_1_CORRIDOR, at.chainage);
}
/** The other direction's carriageway of a route at a chainage, across that chainage's median. */
export function oppositeAt(route: { readonly id: string }, chainage: number, widthM: number): OppositeCarriageway {
  return westboundProfile(route.id, chainage, widthM) ?? oppositeCarriageway(widthM, medianAt(route.id, chainage).gapM);
}

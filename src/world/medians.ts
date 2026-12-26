/**
 * Median and outside roadside of the Hope drive, by chainage, from the corridor file
 * (tools/corridor/hope-highway-1.json, `medianSections` and `roadsideSections`), and of the
 * sections beyond Banff, whose packages carry their own survey of both (section-corridor.ts).
 * Every other route keeps the default: a concrete barrier between the inside shoulders.
 *
 * The median width is measured between the two carriageways' inside paved edges. A section
 * changes it gradually over `medianTaperM` beyond each end, where the next section does not
 * touch it, so the other direction's carriageway eases out and back in instead of stepping.
 */
import { BARRIER_MEDIAN_GAP_M, openingSection, oppositeCarriageway } from './carriageway';
import { openingOpposite, type OpeningCarriageway } from './carriageway-opening';
import type { MedianSection, MedianSectionKind, RoadsideSection } from './corridor-spec';
import { HOPE_HIGHWAY_1_CORRIDOR } from './generated/hope-highway-1';
import type { WorldRoute } from './route';
import { sectionChainage, sectionRouteIds } from './route-sections';
import { corridorAt, corridorGapM, NATURAL_MEDIAN_KEEP_M, naturalMedianAt, widestMedianM } from './section-corridor';
import { sectionCorridor, type SectionCorridorData } from './section-registry';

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
  /** A median so wide that the ground between the carriageways is natural land: each carriageway
   * has a formation and an inside verge of its own (sections beyond Banff). `swaleDepthM` is then
   * that of the grass strip the median starts and ends with. */
  natural?: true;
}

/** Below this width the median is a concrete barrier on the inside verge, as before. */
export const NARROW_MEDIAN_M = 2.2;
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

/** Median of a section beyond Banff at its own chainage. */
export function sectionMedian(corridor: SectionCorridorData, chainage: number, routeId?: string): MedianProfile {
  const gapM = corridorGapM(corridor, chainage, routeId);
  return plainMedian(gapM, naturalMedianAt(corridor, chainage));
}
const plainMedian = (gapM: number, natural: boolean): MedianProfile => gapM < NARROW_MEDIAN_M ? { gapM, kind: 'concrete-barrier', barrier: 'concrete', swaleDepthM: 0 }
  : { gapM, kind: 'grass', barrier: 'none', swaleDepthM: Math.min(MAX_SWALE_DEPTH_M, (gapM / 2 - .3) * SWALE_SLOPE), ...(natural ? { natural: true } : {}) };
/** A median where the two pavements have only parted this far yet (carriageway-opening.ts). */
export function partedMedian(median: MedianProfile, roomM: number): MedianProfile {
  return roomM > median.gapM - .01 ? median : plainMedian(roomM, !!median.natural && roomM >= NATURAL_MEDIAN_KEEP_M);
}
/** Whether the median of a section beyond Banff is natural land at a chainage. */
export function naturalAt(route: Pick<WorldRoute, 'id' | 'sample' | 'dividedShare' | 'hasOppositeCarriageway' | 'length'>, chainage: number): boolean {
  if (chainage < 0 || chainage > route.length || !route.hasOppositeCarriageway(chainage)) return false;
  const median = medianAt(route.id, chainage), width = route.sample(chainage).width, share = route.dividedShare(chainage);
  return !!median.natural && (share >= 1 || !!partedMedian(median, openingSection(width, share).pavedLeftM - oppositeAt(route, chainage, width).pavedInnerM).natural);
}

/** True where a corridor's outside roadside is open: no guardrail except on bridges. */
export function roadsideOpen(corridor: Corridor, chainage: number): boolean {
  return (corridor.roadsideSections ?? []).some(s => s.outside === 'open' && chainage >= s.fromM && chainage <= s.toM);
}

/** Median of a route at a chainage (the default concrete barrier off the Hope drive). */
// A joined race route (src/world/route-sections.ts) looks up the section under the chainage.
export function medianAt(routeId: string, chainage: number): MedianProfile {
  const at = sectionChainage(routeId, chainage);
  if (at.routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId) return medianProfile(HOPE_HIGHWAY_1_CORRIDOR, at.chainage);
  const corridor = sectionCorridor(at.routeId);
  return corridor ? sectionMedian(corridor, at.chainage, at.routeId) : DEFAULT;
}
export function maximumMedianGap(routeId: string): number {
  return Math.max(BARRIER_MEDIAN_GAP_M, ...sectionRouteIds(routeId).map(id => {
    if (id === HOPE_HIGHWAY_1_CORRIDOR.routeId) return HOPE_MAX_MEDIAN_GAP_M;
    const corridor = sectionCorridor(id);
    return corridor ? widestMedianM(corridor) : BARRIER_MEDIAN_GAP_M;
  }));
}
export function outsideOpenAt(routeId: string, chainage: number): boolean {
  const at = sectionChainage(routeId, chainage);
  if (at.routeId === HOPE_HIGHWAY_1_CORRIDOR.routeId) return roadsideOpen(HOPE_HIGHWAY_1_CORRIDOR, at.chainage);
  const corridor = sectionCorridor(at.routeId);
  return !!corridor && corridor.roadsideSections.some(s => s.outside === 'open' && at.chainage >= s.fromM && at.chainage <= s.toM);
}
/** The other direction's carriageway of a route at a chainage, across that chainage's median. Beyond Banff
 * it moves out from the two-way road where that opens into a divided one (carriageway-opening.ts). */
export function oppositeAt(route: { readonly id: string; dividedShare?(chainage: number): number }, chainage: number, widthM: number): OpeningCarriageway {
  const gapM = medianAt(route.id, chainage).gapM, share = route.dividedShare && corridorAt(route.id, chainage) ? route.dividedShare(chainage) : 1;
  return share < 1 ? openingOpposite(widthM, gapM, share) : { ...oppositeCarriageway(widthM, gapM), joined: false };
}

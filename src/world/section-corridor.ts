/**
 * Corridor data of the sections beyond Banff, by route id and chainage: the median between the two
 * carriageways, where a wide median is open country rather than one formation, and how the
 * packages' medians meet at the joins. The data comes with each package (section-registry.ts).
 * The Hope drive's own corridor file stays in medians.ts.
 */
import { BARRIER_MEDIAN_GAP_M } from './carriageway';
import { SECTION_JOIN_GAPS } from './generated/section-joins';
import { JOIN_BLEND_M, joinBlendWeight, sectionChainage } from './route-sections';
import { sectionCorridor, type SectionCorridorData } from './section-registry';

/** A median this wide is natural ground: each carriageway has a formation and inside verge of its own. */
export const NATURAL_MEDIAN_M = 20;
/** It stays so until the median is narrower than this, so the road does not change back and forth. */
export const NATURAL_MEDIAN_KEEP_M = 16;

/** The corridor data under a chainage of a route or a joined route, with the section's own chainage. */
export function corridorAt(routeId: string, chainage: number): { corridor: SectionCorridorData; routeId: string; chainage: number } | undefined {
  const at = sectionChainage(routeId, chainage), corridor = sectionCorridor(at.routeId);
  return corridor && { corridor, ...at };
}

const interpolated = (gaps: SectionCorridorData['medianGaps'], chainage: number): number => {
  if (!gaps.length) return BARRIER_MEDIAN_GAP_M;
  let low = 0, high = gaps.length - 1;
  if (chainage <= gaps[0]![0]) return gaps[0]![1];
  if (chainage >= gaps[high]![0]) return gaps[high]![1];
  while (high - low > 1) { const mid = (low + high) >>> 1; if (gaps[mid]![0] <= chainage) low = mid; else high = mid; }
  const [a, from] = gaps[low]!, [b, to] = gaps[high]!;
  return from + (to - from) * (chainage - a) / (b - a);
};
/** Median between the two carriageways' inside paved edges at a section's own chainage. Near its start it
 * eases from the median of the section before it: the surveys of two packages differ a little there. */
export function corridorGapM(corridor: SectionCorridorData, chainage: number, routeId?: string): number {
  const gap = Math.max(BARRIER_MEDIAN_GAP_M, interpolated(corridor.medianGaps, chainage)), before = routeId === undefined || chainage >= JOIN_BLEND_M ? undefined : SECTION_JOIN_GAPS[routeId];
  return before === undefined ? gap : gap + (before - gap) * joinBlendWeight(chainage);
}

const naturalRuns = new WeakMap<SectionCorridorData, ReadonlyArray<readonly [number, number]>>();
/** Stretches whose median is natural ground: at least NATURAL_MEDIAN_KEEP_M all along and NATURAL_MEDIAN_M somewhere. */
export function naturalMedians(corridor: SectionCorridorData): ReadonlyArray<readonly [number, number]> {
  let runs = naturalRuns.get(corridor);
  if (!runs) {
    const out: Array<[number, number]> = [], gaps = corridor.medianGaps;
    let from: number | null = null, widest = 0;
    const close = (to: number) => { if (from !== null && widest >= NATURAL_MEDIAN_M) out.push([from, to]); from = null; widest = 0; };
    gaps.forEach(([at, gap], i) => {
      const before = gaps[i - 1];
      // Where the line between two entries crosses the narrower limit.
      const cross = before && (before[1] - NATURAL_MEDIAN_KEEP_M) * (gap - NATURAL_MEDIAN_KEEP_M) < 0 ? before[0] + (at - before[0]) * (NATURAL_MEDIAN_KEEP_M - before[1]) / (gap - before[1]) : null;
      if (gap >= NATURAL_MEDIAN_KEEP_M) { from ??= cross ?? (i === 0 ? -Infinity : at); widest = Math.max(widest, gap); } else if (from !== null) close(cross ?? at);
    });
    close(Infinity);
    naturalRuns.set(corridor, runs = out);
  }
  return runs;
}
export function naturalMedianAt(corridor: SectionCorridorData, chainage: number): boolean {
  const runs = naturalMedians(corridor);
  let low = 0, high = runs.length;
  while (low < high) { const mid = (low + high) >>> 1; if (runs[mid]![1] < chainage) low = mid + 1; else high = mid; }
  return low < runs.length && chainage >= runs[low]![0];
}

const widest = new WeakMap<SectionCorridorData, number>();
export function widestMedianM(corridor: SectionCorridorData): number {
  let gap = widest.get(corridor);
  if (gap === undefined) widest.set(corridor, gap = Math.max(BARRIER_MEDIAN_GAP_M, ...corridor.medianGaps.map(g => g[1])));
  return gap;
}

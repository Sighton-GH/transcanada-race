/**
 * High-occupancy (HOV) lanes: the left-most lane of each carriageway on the stretches listed in
 * the corridor file (`hovSections`, tools/corridor/hope-highway-1.json). This module says where
 * they are and how the line beside them is painted; src/render/road-markings.ts paints it, and
 * the signs are in src/world/road-signs.ts. Traffic, rivals and police treat the lane like any
 * other.
 */
import type { HovSection } from './corridor-spec';
import { corridorData } from './generated/active-inventory';
import { sectionChainage } from './route-sections';

/** Vehicles may cross the line beside the HOV lane where it is broken. */
export type HovLine = 'solid' | 'broken';
/** The line is solid this far each side of an interchange's crossroad, where ramp traffic is changing lanes (modelled). */
export const HOV_SOLID_REACH_M = 450;

export function hovSectionAt(routeId: string, chainage: number): HovSection | undefined {
  const at = sectionChainage(routeId, chainage);
  if (at.routeId !== corridorData.routeId) return undefined;
  return corridorData.hovSections?.find(s => at.chainage >= s.fromM && at.chainage < s.toM);
}

/** The line between the HOV lane and the lane beside it, or undefined where there is no HOV lane. */
export function hovLineAt(routeId: string, chainage: number): HovLine | undefined {
  if (!hovSectionAt(routeId, chainage)) return undefined;
  const at = sectionChainage(routeId, chainage).chainage;
  return corridorData.interchanges?.some(i => Math.abs(i.chainageM - at) < HOV_SOLID_REACH_M) ? 'solid' : 'broken';
}

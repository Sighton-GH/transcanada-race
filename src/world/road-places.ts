/**
 * What takes a look at every ramp of a section to work out, kept in a file by scripts/road-places.mjs:
 * where each road sign finds a free spot, and which overpasses of the old data stand where a mapped road does.
 */
import { PLACES } from './generated/road-places';

/** Chainage, lateral offset, 1 on pavement + 2 over the lanes, and the poles of an overhead one. */
export type SignPlace = readonly [number, number, number, (readonly number[])?];
const signs = new Map<string, ReadonlyMap<string, SignPlace>>();

export function signPlaces(routeId: string): ReadonlyMap<string, SignPlace> | undefined {
  const packed = PLACES[routeId]; if (!packed) return undefined;
  let places = signs.get(routeId);
  if (!places) signs.set(routeId, places = new Map(Object.entries(JSON.parse(packed.signs) as Record<string, SignPlace>)));
  return places;
}
/** Chainages, to the metre, or undefined where nothing was worked out. */
export const overpassesOnMappedRoads = (routeId: string): readonly number[] | undefined => PLACES[routeId]?.overpasses;
/** How far the mapped roads and ramps run from the highway, as [chainage, metres], for each 100 m where that is over 200 m. */
export const linkReach = (routeId: string): ReadonlyArray<readonly [number, number]> => PLACES[routeId]?.reach ?? [];

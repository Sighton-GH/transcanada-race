/**
 * What takes a look at every ramp of a section to work out, kept in a file by scripts/road-places.mjs:
 * where each road sign finds a free spot, where a ramp's lane lies on the highway's shoulder, and which overpasses of the old data stand where a mapped road does.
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
const besides = new Map<string, ReadonlyMap<number, number>>();
/** Far edge of a ramp or road that lies on the highway's shoulder there, metres from the route's line; undefined where the shoulder is free. */
export function pavementBeside(routeId: string, chainage: number, side: 1 | -1): number | undefined {
  const list = PLACES[routeId]?.beside; if (!list) return undefined;
  let known = besides.get(routeId); if (!known) besides.set(routeId, known = new Map(list.map(([at, s, far]) => [at * s, far])));
  // The nearest two of the places, 20 m apart, that were looked at: a lane tapers out between them.
  const at = Math.floor(chainage / 20) * 20, near = [known.get(at * side), known.get((at + 20) * side)].filter(far => far !== undefined);
  return near.length ? Math.max(...near) : undefined;
}
/** Chainages from and to where a road meets the highway on the level on this side, if that is within `room` metres of the place. */
export function mouthAt(routeId: string, chainage: number, side: 1 | -1, room = 2): readonly [number, number] | undefined {
  const found = PLACES[routeId]?.mouths?.find(([at, s, half]) => s === side && Math.abs(at - chainage) < half + room);
  return found && [found[0] - found[2], found[0] + found[2]];
}

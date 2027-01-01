import type { LocalFrame } from './geodesy';

/** Terrain vertices use a package-local tangent frame, whose zero is not sea
 * level and whose vertical departs from the local surface along a long road.
 * Use the package's geodetic height for habitat/altitude rules, never for
 * collision positions. Small synthetic fixtures can omit their frame. */
export function landElevationM(frame: LocalFrame | undefined, x: number, y: number, z: number): number {
  return frame ? frame.toGlobal({ x, y, z }).height : y;
}

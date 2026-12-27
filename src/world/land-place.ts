/** Where a tile's ground lies on the ground map: from the race's frame back to the plan of its own road section. */
import type { RigidFrameTransform, Vec3 } from './geodesy';
import { SQUARE_M } from './land-map';

export interface LandPlace {
  /** Number of the section in the race, from 1; 0 is no land. */
  readonly section: number;
  /** Rows of x and z of the turn into the section's frame, then its shift: x = m0 x + m1 y + m2 z + m3, z = m4 x + m5 y + m6 z + m7. */
  readonly m: readonly number[];
}
export function landPlace(section: number, toSection: RigidFrameTransform): LandPlace {
  const { matrix: m, translation: t } = toSection;
  return { section, m: [m[0], m[1], m[2], t.x, m[6], m[7], m[8], t.z] };
}
/** A place of the race frame in the plan of the section. A caller following the camera can keep its output. */
export function onLand({ m }: LandPlace, x: number, y: number, z: number, out = { x: 0, z: 0 }): { x: number; z: number } {
  out.x = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
  out.z = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
  return out;
}
/** Three numbers a vertex: its place on the ground map in fine squares, and the section. */
export function landCoordinates(positions: ArrayLike<number>, anchor: Readonly<Vec3>, place: LandPlace): Float32Array {
  const out = new Float32Array(positions.length), { m, section } = place, sx = m[0]! * anchor.x + m[1]! * anchor.y + m[2]! * anchor.z + m[3]!, sz = m[4]! * anchor.x + m[5]! * anchor.y + m[6]! * anchor.z + m[7]!;
  for (let i = 0; i < out.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    out[i] = (m[0]! * x + m[1]! * y + m[2]! * z + sx) / SQUARE_M; out[i + 1] = (m[4]! * x + m[5]! * y + m[6]! * z + sz) / SQUARE_M; out[i + 2] = section;
  }
  return out;
}

/**
 * True vertical in a local frame. The joined race route lives in one frame (RACE_FRAME_ORIGIN)
 * that reaches about 294 km from its origin, and a frame's y axis is the vertical at its origin
 * only: it leans away from the local vertical by about 0.9 degrees per 100 km (2.6 degrees at
 * Horseshoe Bay and at Banff), and its north turns by up to about 3 degrees. Physics gravity,
 * the cameras, the sky, the clouds and the sun follow the local east-up-north at the player
 * instead, so level road is level and the horizon stays level. Everything else stays in the
 * frame: tiles, the route and the cars on it are placed exactly.
 */
import { LocalFrame, type Quaternion, type Vec3 } from './geodesy';

export interface LocalVertical {
  /** Unit up vector (ellipsoid normal) at the point, in frame coordinates. */
  up: Vec3;
  /** Rotation from the local east-up-north at the point to the frame's axes. */
  rotation: Quaternion;
}

/** The local east-up-north at frame point `p`, in `frame`'s coordinates. */
export function localVerticalAt(frame: LocalFrame, p: Vec3): LocalVertical {
  const g = frame.toGlobal(p), transform = new LocalFrame({ lat: g.lat, lon: g.lon, height: 0 }).transformTo(frame);
  return { up: transform.direction({ x: 0, y: 1, z: 0 }), rotation: { ...transform.quaternion } };
}

/** Angle between the frame's y axis and the true vertical at `p`, degrees. */
export function frameLeanDeg(frame: LocalFrame, p: Vec3): number {
  return Math.acos(Math.min(1, localVerticalAt(frame, p).up.y)) * 180 / Math.PI;
}

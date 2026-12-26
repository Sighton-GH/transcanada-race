/**
 * True vertical in a local frame. The joined race route lives in one frame (RACE_FRAME_ORIGIN)
 * that reaches about 294 km from its origin, and a frame's y axis is the vertical at its origin
 * only: it leans away from the local vertical by about 0.9 degrees per 100 km (2.6 degrees at
 * Horseshoe Bay and at Banff), and its north turns by up to about 3 degrees. Physics gravity,
 * the cameras, the sky, the clouds and the sun follow the local east-up-north at the player
 * instead, so level road is level and the horizon stays level. Everything else stays in the
 * frame: tiles, the route and the cars on it are placed exactly. East of Banff the frame is the
 * bent map of src/world/drive-frame.ts, whose own surface gives the vertical; its true north
 * turns by up to 42 degrees at the eastern end.
 */
import { DriveFrame, rigidFrame, type FrameLike } from './drive-frame';
import { LocalFrame, type Quaternion, type Vec3 } from './geodesy';

export interface LocalVertical {
  /** Unit up vector (ellipsoid normal) at the point, in frame coordinates. */
  up: Vec3;
  /** Rotation from the local east-up-north at the point to the frame's axes. */
  rotation: Quaternion;
}

/** The local east-up-north at frame point `p`, in `frame`'s coordinates. */
export function localVerticalAt(frame: FrameLike, p: Vec3): LocalVertical {
  if (frame instanceof DriveFrame) return frame.verticalAt(p);
  const g = frame.toGlobal(p), transform = new LocalFrame({ lat: g.lat, lon: g.lon, height: 0 }).transformTo(rigidFrame(frame));
  return { up: transform.direction({ x: 0, y: 1, z: 0 }), rotation: { ...transform.quaternion } };
}

/** How far true north is turned from the frame's +z axis at a point, radians clockwise: a car heading
 * `h` in the frame has the compass bearing `h - trueNorthRad`. */
export function trueNorthRad(vertical: LocalVertical): number {
  const { x, y, z, w } = vertical.rotation;
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/** Angle between the frame's y axis and the true vertical at `p`, degrees. */
export function frameLeanDeg(frame: FrameLike, p: Vec3): number {
  return Math.acos(Math.min(1, localVerticalAt(frame, p).up.y)) * 180 / Math.PI;
}

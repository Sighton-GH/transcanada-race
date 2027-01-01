/**
 * Keeps an outside camera out of what is solid: houses, walls, bridges, tunnels, the ground and tall vehicles. Those are
 * drawn from the outside only, so a camera that goes through a wall sees the house vanish. The road's cameras stand on a
 * line from the car, and stop short of the first solid thing on it. Where that leaves hardly any room, as with the tail of
 * the car against a wall, the camera goes up as well and looks down on the car.
 *
 * Trunks, poles, signs and railings do not stop it: it would jerk in and out along every wood. They are drawn from all
 * sides, and a tree in the line of sight is thinned out, never gone (look/forest.ts).
 */
export interface Point { x: number; y: number; z: number }
/** What the camera may not enter (src/app/camera-solids.ts). Places are in the route's frame. */
export interface CameraSolids {
  /** How far a ball of `radiusM` gets from `from` along `way` (a unit vector), at most `farM`. */
  reach(from: Point, way: Point, farM: number, radiusM: number): number;
  /** How far an eye has to move along `way` to be out of what it stands in; 0 where it stands in nothing. */
  buried(eye: Point, way: Point, farM: number): number;
}
export const CAMERA_ROOM = {
  /** Kept between the camera and what stops it: more than its near plane, out to the corner of a wide picture. */
  radiusM: .6,
  /** With less room than this behind the car the camera looks for a better place higher up. */
  enoughM: 5,
  /** It goes back down once there is this much more, so that it does not go up and down on one spot. */
  spareM: .6,
  /** The heights it tries, as turns up from its own place about the car, radians. */
  raises: [.3, .6, .9, 1.15],
  /** How fast it goes up and down, and out again once there is room, per second. Inward it goes at once: it is never inside. */
  raisePerS: 5, lowerPerS: 2, outPerS: 3,
} as const;

/** The ball must cover the corners of the camera's near plane, not just its eye. Babylon uses vertical FOV. */
export function cameraFootprintRadius(nearM: number, verticalFov: number, aspect: number): number {
  if (!(nearM > 0 && verticalFov > 0 && verticalFov < Math.PI && aspect > 0) || ![nearM, verticalFov, aspect].every(Number.isFinite)) return CAMERA_ROOM.radiusM;
  const halfHeight = nearM * Math.tan(verticalFov / 2);
  return Math.max(CAMERA_ROOM.radiusM, Math.hypot(nearM, halfHeight, halfHeight * aspect));
}

const add = (a: Point, b: Point, k: number): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
/** `way` turned up by an angle in its own upright plane, never past straight up. */
export function raised(way: Point, up: Point, angle: number): Point {
  if (!angle) return way;
  const rise = dot(way, up), flat = add(way, up, -rise), wide = Math.hypot(flat.x, flat.y, flat.z); if (wide < 1e-4) return way;
  const turned = Math.min(Math.PI / 2 - .12, Math.atan2(rise, wide) + angle), size = Math.hypot(rise, wide);
  return add({ x: flat.x / wide * Math.cos(turned) * size, y: flat.y / wide * Math.cos(turned) * size, z: flat.z / wide * Math.cos(turned) * size }, up, Math.sin(turned) * size);
}

export class CameraRoom {
  /** Turned up from its own place now, radians. */
  raise = 0;
  /** Distance to the car now, while something holds the camera in; null while nothing does. */
  private heldM: number | null = null;
  reset(): void { this.raise = 0; this.heldM = null; }
  /** Where the camera stands instead of `eye`, round `centre` at the car. The same point comes back where there is room. */
  place(solids: CameraSolids, centre: Point, eye: Point, up: Point, dt: number, radiusM: number = CAMERA_ROOM.radiusM): Point {
    const wanted = Math.hypot(eye.x - centre.x, eye.y - centre.y, eye.z - centre.z); if (!(wanted > .01)) return eye;
    const way = { x: (eye.x - centre.x) / wanted, y: (eye.y - centre.y) / wanted, z: (eye.z - centre.z) / wanted };
    const { enoughM, spareM, raises, raisePerS, lowerPerS, outPerS } = CAMERA_ROOM, reach = (angle: number) => solids.reach(centre, raised(way, up, angle), wanted, radiusM);
    let room = reach(0), goal = 0;
    const enough = Math.min(wanted, enoughM + (this.raise > 0 ? spareM : 0));
    if (room < enough) {
      let best = room;
      for (const angle of raises) { const there = reach(angle); if (there > best + .3) { best = there; goal = angle; } if (there >= enough) break; }
    }
    this.raise = goal + (this.raise - goal) * Math.exp(-(goal > this.raise ? raisePerS : lowerPerS) * Math.max(0, dt)); if (Math.abs(this.raise) < .002) this.raise = 0;
    if (this.raise) room = reach(this.raise);
    if (this.heldM === null && room >= wanted) return this.raise ? add(centre, raised(way, up, this.raise), wanted) : eye;
    const from = this.heldM ?? wanted, out = from + (wanted - from) * (1 - Math.exp(-outPerS * Math.max(0, dt))), at = Math.min(room, out);
    this.heldM = wanted - at < .02 ? null : at;
    return add(centre, raised(way, up, this.raise), at);
  }
}

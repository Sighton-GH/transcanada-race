/**
 * Watch mode's camera: an orbit camera that follows the car while the autopilot drives. The
 * viewer can drag to orbit, scroll or pinch to zoom and right-drag to pan, and the view keeps
 * that angle and offset relative to the car as it turns and moves, rather than snapping back.
 * Pure maths on the orbit camera's own fields, so it is testable without a GPU.
 */
export interface WatchOrbit { alpha: number; beta: number; radius: number; target: { x: number; y: number; z: number } }
export interface WatchPoint { x: number; y: number; z: number }

export const WATCH_CAMERA = {
  /** Default pose: low behind the car, so about a third of the picture is sky and land, not road. */
  beta: 1.4, radius: 10.5,
  /** The orbit centre sits this far above the car's origin. */
  targetHeightM: .9,
  /** How quickly the view turns after the car's heading (per second); smooths small yaw wobble. */
  headingFollowPerS: 4,
  /** A pan is kept within this distance of the car so it cannot be lost. */
  maxPanM: 120,
  /** Closest approach in watch mode. */
  lowerRadiusLimitM: 3,
  /** A pan component smaller than this is rounding left by reading the pan back, not a drag. */
  panEpsilonM: 1e-6,
} as const;

const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));
/** Drops the rounding residue, so an unpanned view stays exactly on the car however far it drives. */
const settled = (n: number) => Math.abs(n) < WATCH_CAMERA.panEpsilonM ? 0 : n;
/** ArcRotateCamera alpha that looks along the car's heading from behind it (forward = sin, cos). */
export const behindAlpha = (heading: number) => -heading - Math.PI / 2;

export class WatchCameraRig {
  /** Heading and car position the view was placed from last frame; null before the first frame. */
  private heading: number | null = null;
  private anchor: WatchPoint = { x: 0, y: 0, z: 0 };
  private relativeAlpha = 0;
  private pan = { right: 0, forward: 0, up: 0 };

  /** Back to the default pose behind the car, as the camera key asks. */
  reset(orbit: WatchOrbit): void {
    this.heading = null; this.relativeAlpha = 0; this.pan = { right: 0, forward: 0, up: 0 };
    orbit.beta = WATCH_CAMERA.beta; orbit.radius = WATCH_CAMERA.radius;
  }
  /** A floating-origin rebase moved every rendered position by -delta. */
  shift(delta: WatchPoint): void { this.anchor = { x: this.anchor.x - delta.x, y: this.anchor.y - delta.y, z: this.anchor.z - delta.z }; }
  /** The viewer's orbit angle and pan relative to the car, for display and tests. */
  get offsets(): { relativeAlpha: number; pan: { right: number; forward: number; up: number } } { return { relativeAlpha: this.relativeAlpha, pan: { ...this.pan } }; }

  /** Call once a frame before rendering, with the car's rendered position. */
  follow(orbit: WatchOrbit, position: WatchPoint, heading: number, dt: number): void {
    if (this.heading !== null) {
      // Whatever the viewer did to the orbit since the last frame is kept, relative to the car.
      this.relativeAlpha = wrap(orbit.alpha - behindAlpha(this.heading));
      const s = Math.sin(this.heading), c = Math.cos(this.heading);
      const dx = orbit.target.x - this.anchor.x, dz = orbit.target.z - this.anchor.z;
      const pan = { right: dx * c - dz * s, forward: dx * s + dz * c, up: orbit.target.y - this.anchor.y - WATCH_CAMERA.targetHeightM };
      const length = Math.hypot(pan.right, pan.forward, pan.up), scale = length > WATCH_CAMERA.maxPanM ? WATCH_CAMERA.maxPanM / length : 1;
      this.pan = Number.isFinite(length) ? { right: settled(pan.right * scale), forward: settled(pan.forward * scale), up: settled(pan.up * scale) } : { right: 0, forward: 0, up: 0 };
    }
    const rate = 1 - Math.exp(-Math.max(0, dt) * WATCH_CAMERA.headingFollowPerS);
    this.heading = this.heading === null ? wrap(heading) : wrap(this.heading + wrap(heading - this.heading) * rate);
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    orbit.alpha = behindAlpha(this.heading) + this.relativeAlpha;
    orbit.target.x = position.x + c * this.pan.right + s * this.pan.forward;
    orbit.target.y = position.y + WATCH_CAMERA.targetHeightM + this.pan.up;
    orbit.target.z = position.z - s * this.pan.right + c * this.pan.forward;
    this.anchor = { x: position.x, y: position.y, z: position.z };
  }
}

/** Keep most of the view distance beyond the car, including on Minimum without far terrain. */
export function orbitLimitM(viewDistanceM: number): number { return viewDistanceM * .05; }

/** Babylon clamps to upperRadiusLimit on input. Move that stop with the camera
 * while easing inward, so a lower Auto tier cannot snap an existing orbit. */
export function fitOrbit(orbit: { radius: number; upperRadiusLimit: number | null; inertialRadiusOffset: number }, limit: number, dt: number): void {
  if (orbit.radius > limit) {
    const excess = (orbit.radius - limit) * Math.exp(-5 * Math.max(0, dt));
    orbit.radius = limit + (excess < .05 ? 0 : excess);
    orbit.inertialRadiusOffset = Math.max(0, orbit.inertialRadiusOffset);
  }
  orbit.upperRadiusLimit = Math.max(limit, orbit.radius);
}

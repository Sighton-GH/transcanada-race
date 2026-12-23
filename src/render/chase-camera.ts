/**
 * The chase camera's follow. Easing towards the car by `1 - exp(-rate * dt)` a frame is only
 * right for a car that stands still: behind a moving one the distance settles at a value that
 * depends on the frame time, so at 180 km/h each frame a few milliseconds longer or shorter than
 * the last moves the car several centimetres on the screen, which reads as stutter. This is the
 * exact solution for a target moving steadily through the frame, so the distance does not
 * depend on how the time was cut into frames.
 */
export interface FollowPoint { x: number; y: number; z: number }
export const CHASE_FOLLOW_PER_S = 7;
/** Farther than this the camera jumps to its place instead of flying across the world. */
const JUMP_M = 100;

export class ChaseFollow {
  private target: FollowPoint | null = null;
  /** Forget the last target: another camera was used, or the car was moved. */
  reset(): void { this.target = null; }
  /** A floating-origin rebase moved every rendered position by -delta. */
  shift(delta: FollowPoint): void { if (this.target) this.target = { x: this.target.x - delta.x, y: this.target.y - delta.y, z: this.target.z - delta.z }; }
  /** Moves `camera` for a frame of `dt` seconds in which its place moved from the last one to `desired`. */
  follow(camera: FollowPoint, desired: Readonly<FollowPoint>, dt: number, rate = CHASE_FOLLOW_PER_S): void {
    const from = this.target;
    this.target = { x: desired.x, y: desired.y, z: desired.z };
    if (Math.hypot(camera.x - desired.x, camera.y - desired.y, camera.z - desired.z) > JUMP_M) { camera.x = desired.x; camera.y = desired.y; camera.z = desired.z; return; }
    if (!(dt > 0)) return;
    const decay = Math.exp(-rate * dt);
    // A teleport within the jump distance is eased like a standing target, not extrapolated.
    const moving = from && Math.hypot(desired.x - from.x, desired.y - from.y, desired.z - from.z) < 150 * dt + 1 ? from : null;
    const axis = (cam: number, to: number, was: number) => {
      const steady = (to - was) / dt / rate;
      return to - (steady + (was - cam - steady) * decay);
    };
    camera.x = axis(camera.x, desired.x, moving ? moving.x : desired.x);
    camera.y = axis(camera.y, desired.y, moving ? moving.y : desired.y);
    camera.z = axis(camera.z, desired.z, moving ? moving.z : desired.z);
  }
}

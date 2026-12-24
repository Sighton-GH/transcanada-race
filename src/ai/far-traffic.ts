import type { VehicleState } from '../vehicles';
import { getVehicleDefinition, GRAVITY } from '../vehicles';
import { OPPOSITE_CROSSFALL } from '../world/corridor-grading';
import { oppositeAt } from '../world/medians';
import { levelAcross } from '../world/race-vertical';
import type { WorldRoute } from '../world/route';

/**
 * Ordinary traffic away from everybody moves along its lane without a body, wheels or springs, at about a thirtieth of the
 * cost. It keeps the exact height, tilt and place across the road it had, so that neither the change nor the change back shows.
 */
type Rotation = NonNullable<VehicleState['rotation']>;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const times = (a: Rotation, b: Rotation): Rotation => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
const back = (q: Rotation): Rotation => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

/** Height of the paved surface at an offset, over the middle of our own road. */
export function levelBeside(route: WorldRoute, progressM: number, offsetM: number, heading: number, widthM: number): number {
  return offsetM * levelAcross(route, progressM, heading) - (route.twoWayAt(progressM) ? Math.min(1, 2 * route.dividedShare(progressM)) : 1) * (route.undividedAt(progressM) ? 0 : OPPOSITE_CROSSFALL * Math.max(0, oppositeAt(route, progressM, widthM).pavedInnerM - offsetM));
}

/** How near the player (m along the road) and how soon to be met (s) a vehicle needs its full physics: on the player's own road, and across a median. */
const OWN = { aheadM: 200, behindM: 120, meetS: 2 }, ACROSS = { aheadM: 80, behindM: 60, meetS: .8 };
/** It gets its body back at once, but gives it up only this much farther out. */
const SPARE = 1.2;
/** An oncoming vehicle where a two-way road opens into a divided one, or within 40 m of there, or not yet in its lane beyond. The road drawn there has no way across for it. */
export function crossesOver(route: WorldRoute, progressM: number, direction: 1 | -1, asideM: number): boolean {
  if (direction > 0 || !route.twoWayAt(progressM)) return false;
  const share = route.dividedShare(progressM);
  // A tunnel on the way has no bore drawn for it.
  if (share > 0 && ![0, 40].every(m => route.hasOppositeCarriageway(Math.max(0, progressM - m)) || route.undividedAt(Math.max(0, progressM - m)))) return true;
  return share > 0 && (share < 1 || asideM > .4) || share === 0 && (asideM > .4 || route.dividedShare(Math.max(0, progressM - 40)) > 0) || share === 1 && route.dividedShare(Math.max(0, progressM - 40)) < 1;
}
export interface NearCar { progressM: number; lateralM: number; speedMps: number }
/** True if the player, or a racer or police car on its road, is or soon will be near enough to touch it or look closely. */
export function needsPhysics(car: { progressM: number; lateralM: number; alongMps: number; across: boolean; separationM: number }, player: NearCar, others: readonly NearCar[], coasting: boolean): boolean {
  const share = coasting ? 1 : SPARE, gap = car.progressM - player.progressM, near = car.across ? ACROSS : OWN;
  if (car.separationM < (gap > 0 ? near.aheadM : near.behindM) * share) return true;
  const closing = gap > 0 ? player.speedMps - car.alongMps : car.alongMps - player.speedMps;
  if (closing > 0 && Math.abs(gap) < closing * near.meetS * share) return true;
  for (const other of others) {
    const away = car.progressM - other.progressM, approach = away > 0 ? other.speedMps - car.alongMps : car.alongMps - other.speedMps;
    if (Math.abs(car.lateralM - other.lateralM) < 9 && Math.abs(away) < (35 + Math.max(0, approach) * 1.5) * share) return true;
  }
  return false;
}

/** Seconds between two looks at the road and traffic ahead; hardest braking on the way (m/s2). */
const LOOK_S = .2, BRAKE = 6;
export class Coaster {
  private lateralM: number;
  private readonly heightM: number;
  private readonly tilt: Rotation;
  private accelerationMps2 = 0;
  private sideMps = 0;
  private lookAtS: number;
  constructor(state: VehicleState, private readonly route: WorldRoute, private progressM: number, private readonly direction: 1 | -1, lateralM: number, elapsedS: number, private readonly road: (heading: number, grade: number) => Rotation) {
    const at = route.sample(progressM); this.lateralM = lateralM;
    this.heightM = state.position.y - at.y - levelBeside(route, progressM, lateralM, at.heading, at.width);
    this.tilt = times(back(this.roadAt(at)), state.rotation ?? this.roadAt(at));
    this.lookAtS = elapsedS;
  }
  private roadAt(at: { heading: number; grade: number }): Rotation { return this.road(at.heading + (this.direction > 0 ? 0 : Math.PI), at.grade * this.direction); }
  get offsetM(): number { return this.lateralM; }
  /** Asks for the speed to aim at a few times a second (`target`), as the driver of a car with a body would have it. */
  look(state: VehicleState, elapsedS: number, mostMps2: number, target: () => number): void {
    if (elapsedS < this.lookAtS) return;
    this.lookAtS = elapsedS + LOOK_S; this.accelerationMps2 = clamp((target() - state.speedMps) / .8, -BRAKE, state.fuelL > 0 ? mostMps2 : -.3);
  }
  /** `crossing`: on its way between a two-way road and its own carriageway beyond the median, which takes it 11 m across in 100 m. */
  move(state: VehicleState, laneOffsetM: number, dt: number, crossing = false): number {
    const v = Math.max(0, state.speedMps + this.accelerationMps2 * dt), most = crossing ? 5 : 1.1, wish = clamp((laneOffsetM - this.lateralM) * (crossing ? 2 : .8), -most, most) * Math.min(1, v / 8);
    this.sideMps += clamp(wish - this.sideMps, -(crossing ? 5 : .8) * dt, (crossing ? 5 : .8) * dt);
    this.lateralM += this.sideMps * dt; this.progressM = clamp(this.progressM + v * dt * this.direction, 0, this.route.length);
    const at = this.route.sample(this.progressM), cos = Math.cos(at.heading), sin = Math.sin(at.heading), yaw = v > 1 ? Math.atan(this.sideMps * this.direction / v) / 2 : 0;
    const old = state.heading, turned = times({ x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) }, times(this.roadAt(at), this.tilt)), q = turned;
    state.position = { x: at.x + cos * this.lateralM, y: at.y + levelBeside(this.route, this.progressM, this.lateralM, at.heading, at.width) + this.heightM, z: at.z - sin * this.lateralM };
    state.rotation = q; state.heading = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    // The road's direction changes a little at a time from point to point; a body that woke with such a step for its spin would swerve.
    const turn = state.heading - old; state.yawRate += (Math.atan2(Math.sin(turn), Math.cos(turn)) / dt - state.yawRate) * Math.min(1, dt * 4);
    state.angularVelocity = { x: 0, y: state.yawRate, z: 0 };
    state.speedMps = v; state.lateralSpeedMps = 0; state.verticalSpeedMps = 0; state.accelerationMps2 = this.accelerationMps2; state.lateralAccelerationMps2 = 0;
    const def = getVehicleDefinition(state.definitionId), spin = v / def.wheelRadiusM;
    // Fuel for the work of holding or gaining speed on this slope, by the same efficiencies as with full physics (dynamics.ts).
    const pull = Math.max(0, .5 * 1.225 * def.dragAreaM2 * v * v + def.massKg * (GRAVITY * (.012 + at.grade * this.direction) + this.accelerationMps2)), burnt = Math.min(state.fuelL, (pull * v / .91 / .32 / 34_000_000 + .00055) * dt);
    state.fuelL -= burnt; state.fuelUsedL += burnt;
    for (const wheel of Object.values(state.wheels)) { wheel.angularSpeedRad = spin; wheel.angleRad = (wheel.angleRad + spin * dt) % (Math.PI * 2); wheel.slipRatio = 0; wheel.slipAngleRad = 0; }
    state.steeringAngleRad = 0; state.distanceM += v * dt; state.elapsedS += dt;
    return this.progressM;
  }
}

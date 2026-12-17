// Speed-sensitive keyboard steering (G08.01, G08.06). A key is on or off, so the game decides how far
// the wheels turn while it is held. These functions turn the held-key build-up (0..1) into the steer
// command for stepVehicle, whose own speed-sensitive lock (steeringAssistFactor) still applies.
import { steeringAssistFactor } from '../vehicles/dynamics';

const STANDARD_GRAVITY = 9.80665;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

/** What the steering needs to know about the car and how it is moving. */
export interface SteeringMotion {
  speedMps: number; lateralSpeedMps: number; yawRate: number;
  wheelbaseM: number; maxSteerRad: number;
  /** The car's own tyre friction coefficient (dry road). */
  tyreGrip: number;
  /** Speed-sensitive steering assist (settings.steeringHelp), as in stepVehicle. */
  steeringHelp: boolean;
}

/**
 * Lateral acceleration a fully held key asks for, as a share of the dry tyre grip.
 * Near the limit in town, a little further from it at highway and race speeds, so holding a key
 * makes a firm turn the tyres can carry instead of a slide. Grip, not this number, still sets
 * the real limit: on a wet road the same key can ask for more than the road gives.
 */
export function keyboardGripShare(speedMps: number): number {
  return clamp(0.85 - Math.max(0, Math.abs(speedMps) - 15) * 0.006, 0.72, 0.85);
}

/** Road-wheel angle (rad) of the stepVehicle lock for a steer command of 1. */
export function dynamicsLockRad(motion: Pick<SteeringMotion, 'speedMps' | 'maxSteerRad' | 'steeringHelp'>): number {
  return motion.maxSteerRad * (motion.steeringHelp ? steeringAssistFactor(motion.speedMps) : 1);
}

/**
 * Rear-axle slip (rad), positive when the tail slides to the right. The rear axle is taken as half
 * the wheelbase behind the centre of mass; while the tyres grip it hardly moves sideways.
 */
export function sideslipRad(motion: Pick<SteeringMotion, 'speedMps' | 'lateralSpeedMps' | 'yawRate' | 'wheelbaseM'>): number {
  return Math.atan2(motion.lateralSpeedMps - motion.wheelbaseM * 0.5 * motion.yawRate, Math.max(3, Math.abs(motion.speedMps)));
}
/** Rear-axle slip beyond which a key pressed towards the slide counts as countersteer. */
export const COUNTERSTEER_SLIP_RAD = 3 * Math.PI / 180;

/**
 * Largest steer command (0..1) a key may ask for. Below about 25 km/h this is full lock; above it
 * the wheel angle of a steady turn at the keyboard grip share (neutral-steer kinematics).
 * Countersteering a slide may always reach the angle that points the front wheels where the car
 * is going, so a tail-out slide can be caught at any speed.
 */
export function keyboardSteerLimit(motion: SteeringMotion, direction: number): number {
  const lock = dynamicsLockRad(motion);
  if (!(lock > 0)) return 0;
  const speed = Math.abs(motion.speedMps);
  const lateral = keyboardGripShare(speed) * motion.tyreGrip * STANDARD_GRAVITY;
  const turn = Math.atan(motion.wheelbaseM * lateral / Math.max(1, speed * speed));
  let angle = Math.min(lock, turn);
  const beta = sideslipRad(motion);
  if (direction !== 0 && Math.sign(direction) === Math.sign(beta) && Math.abs(beta) > COUNTERSTEER_SLIP_RAD) {
    // Front-axle travel direction relative to the nose (front axle about half the wheelbase ahead).
    const frontTravel = Math.abs(Math.atan2(motion.lateralSpeedMps + motion.wheelbaseM * 0.5 * motion.yawRate, Math.max(3, speed)));
    angle = Math.max(angle, Math.min(lock, frontTravel + 0.02));
  }
  return clamp(angle / lock, 0, 1);
}

/**
 * Progressive key response: at speed the first part of a key press turns the wheels gently, so a
 * short tap makes a small correction and a held key still reaches the limit. Linear when parking.
 */
export function keyboardSteerShape(buildUp: number, speedMps: number): number {
  const x = clamp(Math.abs(buildUp), 0, 1), progressive = clamp((Math.abs(speedMps) - 5) / 15, 0, 1);
  return Math.sign(buildUp) * x * (1 - progressive * 0.6 * (1 - x));
}

/** True when the key pressed (direction, +1 right) steers towards the way the car is sliding. */
export function isCountersteer(motion: Pick<SteeringMotion, 'speedMps' | 'lateralSpeedMps' | 'yawRate' | 'wheelbaseM'>, direction: number): boolean {
  const beta = sideslipRad(motion);
  return direction !== 0 && Math.sign(direction) === Math.sign(beta) && Math.abs(beta) > COUNTERSTEER_SLIP_RAD;
}

/** Key build-up (0..1) from which a held key keeps turning the wheel past the grip limit. */
export const FULL_LOCK_FROM = 0.8;

/**
 * Steer command (-1..1) for a held key. The first part of a press works as before: a tap or a
 * lane change asks for no more than the tyres can carry (keyboardSteerLimit). Keep holding and the
 * wheel goes on turning to the car's full lock in that direction, about 0.8 s into the press, so
 * turning harder than the grip allows can slide the car out. The player decides, not the assist.
 * `ceiling` caps the held-key angle; countersteering passes the slide-catching angle here.
 */
export function keyboardSteerCommand(buildUp: number, speedMps: number, limit: number, ceiling = 1): number {
  const x = clamp(Math.abs(buildUp), 0, 1), top = clamp(ceiling, 0, 1), safe = Math.min(top, clamp(limit, 0, 1));
  const past = clamp((x - FULL_LOCK_FROM) / (1 - FULL_LOCK_FROM), 0, 1);
  return keyboardSteerShape(buildUp, speedMps) * (safe + (top - safe) * past);
}

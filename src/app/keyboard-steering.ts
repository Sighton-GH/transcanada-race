// Keyboard and gamepad steering (G08.01, G08.06). Keys and thumbsticks have no force feedback, so
// the game does for the player what a real steering wheel's feel does for a driver (see
// docs/STEERING-FEEL.md, 21 December 2026):
//  - the steering input is a share of the front tyres' grip, not of the steering lock: full input
//    turns the front wheels to the slip angle where the tyres grip hardest, at any speed, so a held
//    key or a full stick is a firm turn at the limit instead of a lock that washes the nose wide;
//  - with no input the front wheels follow the way the front of the car is travelling, as a real
//    car's caster pulls them, so letting go straightens the car and a slide is partly caught by
//    itself;
//  - keys build up in a short, steady ramp (gentler at speed) and return quickly, and pressing the
//    other key goes straight through the centre.
// Below town speeds the input turns the wheels in proportion to full lock instead, for parking.
import { PEAK_SLIP_RATIO, steeringAssistFactor } from '../vehicles/dynamics';

const STANDARD_GRAVITY = 9.80665;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

/** What the steering needs to know about the car and how it is moving. */
export interface SteeringMotion {
  speedMps: number; lateralSpeedMps: number; yawRate: number;
  wheelbaseM: number; maxSteerRad: number;
  /** Tyre friction coefficient: the effective grip of the last physics step (road, wear), or the car's dry grip. */
  tyreGrip: number;
  /** Speed-sensitive steering assist (settings.steeringHelp), as in stepVehicle. */
  steeringHelp: boolean;
  /** Share of the car's weight on the front axle (definition). Default 0.5. */
  frontWeightFraction?: number;
  /** Cornering stiffness, N/rad (definition). */
  corneringStiffnessNPerRad?: number;
  /** Weight the tyres carry now, N (wheel loads, including downforce). Default mass times g. */
  totalLoadN?: number;
  massKg?: number;
  /** Stability assist on. With it off a held key goes on past the grip limit to full lock. */
  stability?: boolean;
}

/** Seconds for a held key to reach full input: quick in town, a little gentler at highway speed. */
export function keyboardRampSeconds(speedMps: number): number {
  const v = Number.isFinite(speedMps) ? Math.abs(speedMps) : 0;
  // 0.2 s up to 40 km/h, 0.5 s at 130 km/h, then slowly longer to 0.8 s at about 345 km/h.
  return v <= 36 ? clamp(0.2 + (v - 11) * 0.012, 0.2, 0.5) : Math.min(0.8, 0.5 + (v - 36) * 0.005);
}

/**
 * Key response curve: when parking the input is linear; at speed the first part of a press turns
 * the wheels gently (input to the power 1.8 on the highway, 2.6 from about 290 km/h), so a tap is a small correction and a
 * held key still reaches the full turn within about half a second.
 */
export function keyboardShape(buildUp: number, speedMps: number): number {
  const x = clamp(Number.isFinite(buildUp) ? buildUp : 0, -1, 1);
  const v = Number.isFinite(speedMps) ? Math.abs(speedMps) : 0;
  const progressive = clamp((v - 8) / 20, 0, 1), veryFast = clamp((v - 40) / 40, 0, 1);
  return Math.sign(x) * Math.abs(x) ** (1 + KEY_CURVE * progressive + 0.8 * veryFast);
}
/** Extra exponent of the key response curve at highway speed. */
export const KEY_CURVE = 0.8;
/** Seconds for the input to return from full to the centre once the key is let go. */
export const KEYBOARD_RETURN_SECONDS = 0.1;
/** Seconds a thumbstick input takes to travel its full range (a light filter, as racing games use). */
export const STICK_TRAVEL_SECONDS = 0.1;
/** Thumbstick response curve: above 1 the centre of the stick is less sensitive, for fine corrections. */
export const STICK_GAMMA = 1.5;
/** Share of the peak front slip angle that full input asks for. */
export const TARGET_SLIP_SHARE = 0.8;
/** How strongly the front wheels follow a sliding tail (caster), so a slide is partly caught by itself. */
export const SELF_STEER = 0.8;
/** Rear-axle slip (rad) that normal cornering uses; self-steer follows only the slide beyond it. */
export const SLIDE_DEADBAND_RAD = 4 * Math.PI / 180;
/** With the stability assist off, a key held this long at full input goes on to full lock. */
export const OVER_LIMIT_AFTER_S = 0.15;
export const OVER_LIMIT_BLEND_S = 0.3;
/** Yaw guard: share of tyre grip taken as the steady-turn limit, where easing starts (share of that yaw rate) and how fast. */
export const YAW_GUARD_GRIP = 0.9;
export const YAW_GUARD_FROM = 0.9;
export const YAW_GUARD_GAIN = 4;
/** Time constant (s) of the smoothed yaw rate the turn part of the steering follows. */
export const TURN_YAW_SMOOTHING_S = 0.2;

/** Thumbstick position (after the deadzone) to steering input, -1..1. */
export function stickResponse(value: number): number {
  const x = clamp(Number.isFinite(value) ? value : 0, -1, 1);
  return Math.sign(x) * Math.abs(x) ** STICK_GAMMA;
}

/** Road-wheel angle (rad) of the stepVehicle lock for a steer command of 1. */
export function dynamicsLockRad(motion: Pick<SteeringMotion, 'speedMps' | 'maxSteerRad' | 'steeringHelp'>): number {
  return motion.maxSteerRad * (motion.steeringHelp ? steeringAssistFactor(motion.speedMps) : 1);
}

/** Front slip angle (rad) where the front tyres grip hardest, from the stepVehicle tyre model. */
export function frontPeakSlipRad(motion: SteeringMotion): number {
  const mass = motion.massKg ?? 1600;
  const load = motion.totalLoadN !== undefined && motion.totalLoadN > 0 ? motion.totalLoadN : mass * STANDARD_GRAVITY;
  const stiffness = motion.corneringStiffnessNPerRad ?? 115000;
  // frontStiffness = 2 C Ff / F and frontMax ~ grip Ff in stepVehicle, so the axle's normalised
  // slip reaches PEAK_SLIP_RATIO at grip F / 2 C.
  return clamp(PEAK_SLIP_RATIO * motion.tyreGrip * load / (2 * stiffness), 0.02, 0.2);
}

/** Rear-axle slip (rad), positive when the tail slides to the right. */
export function sideslipRad(motion: Pick<SteeringMotion, 'speedMps' | 'lateralSpeedMps' | 'yawRate' | 'wheelbaseM'> & { frontWeightFraction?: number }): number {
  const b = motion.wheelbaseM * (motion.frontWeightFraction ?? 0.5);
  return Math.atan2(motion.lateralSpeedMps - b * motion.yawRate, Math.max(3, Math.abs(motion.speedMps)));
}

/** 0 when parking, 1 from about 50 km/h: how much the input works on grip rather than on lock. */
export function gripSteeringWeight(speedMps: number): number {
  return clamp((speedMps - 6) / 8, 0, 1);
}

/**
 * Road-wheel angle (rad) for a steering input (-1..1). Above town speeds the front wheels point
 * along the front axle's travel, then on by the input's share of the peak slip angle. The travel
 * has two parts: the tail's slide beyond normal cornering, which the wheels always follow (caster:
 * this is what catches a slide), and the turn itself (yaw rate times the front axle's distance
 * ahead), which they follow only as far as the input is held, so letting go straightens the car.
 * `turnYawRate` is a smoothed yaw rate for that turn part, which keeps the wheel from chasing the
 * car's own rotation as a turn builds. `overLimit` (0..1) moves a full input on towards full lock
 * (only used with the stability assist off).
 */
export function steeringTargetRad(input: number, motion: SteeringMotion, overLimit = 0, turnYawRate = motion.yawRate): number {
  const x = clamp(Number.isFinite(input) ? input : 0, -1, 1);
  const lock = dynamicsLockRad(motion);
  const byLock = x * lock;
  const w = gripSteeringWeight(motion.speedMps);
  if (w === 0) return byLock;
  const speed = Math.max(3, Math.abs(motion.speedMps));
  const a = motion.wheelbaseM * (1 - (motion.frontWeightFraction ?? 0.5));
  // Countersteer by itself only once the tail slides beyond normal cornering.
  const rear = sideslipRad(motion);
  const slide = Math.sign(rear) * Math.max(0, Math.abs(rear) - SLIDE_DEADBAND_RAD);
  const turn = Math.atan2(a * (Number.isFinite(turnYawRate) ? turnYawRate : motion.yawRate), speed);
  // As the car's rotation passes what the tyres can hold in a steady turn, the wheel eases off,
  // much as a real wheel goes light, so a sudden full input does not swing the nose past the turn.
  const steadyYaw = YAW_GUARD_GRIP * motion.tyreGrip * STANDARD_GRAVITY / speed;
  const rotation = Math.sign(x) * motion.yawRate / steadyYaw;
  // With the stability assist off the wheel does not ease off: the player asked for a looser car.
  const ease = motion.stability === false ? 1 : clamp(1 - (rotation - YAW_GUARD_FROM) * YAW_GUARD_GAIN, 0, 1);
  const byGrip = SELF_STEER * slide + Math.abs(x) * turn + x * ease * TARGET_SLIP_SHARE * frontPeakSlipRad(motion);
  const target = byLock + (byGrip - byLock) * w;
  // Going on to full lock is for turning harder, never for a countersteer, which stops where it catches the slide.
  const countersteer = Math.sign(x) === Math.sign(rear) && Math.abs(rear) > SLIDE_DEADBAND_RAD;
  const over = countersteer ? 0 : clamp(overLimit, 0, 1) * Math.abs(x);
  return clamp(target + (byLock - target) * over, -lock, lock);
}

/** Steer command (-1..1) for stepVehicle, whose own speed-sensitive lock applies to it. */
export function steeringCommand(input: number, motion: SteeringMotion, overLimit = 0, turnYawRate = motion.yawRate): number {
  const lock = dynamicsLockRad(motion);
  if (!(lock > 0)) return 0;
  return clamp(steeringTargetRad(input, motion, overLimit, turnYawRate) / lock, -1, 1);
}

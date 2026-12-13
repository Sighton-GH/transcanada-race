// Stability assist (ESC) yaw moment. G06.03, G08.06.
// Modelled, not sourced: a production ESC brakes single wheels to hold the yaw rate the driver
// asks for, but never more than the tyres can carry, and to stop the body sideslip growing.
// Here that braking is represented by its resulting yaw moment, bounded by what one side's
// brakes could produce on the available grip.

const STANDARD_GRAVITY = 9.80665;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

export interface StabilityInput {
  speedMps: number; lateralSpeedMps: number; yawRate: number; steeringAngleRad: number;
  wheelbaseM: number; trackM: number; yawInertia: number;
  /** Distance from the centre of mass back to the rear axle, m. */
  rearAxleM: number;
  /** Effective tyre friction coefficient (tyre, road, wear, damage). */
  tyreGrip: number;
  /** Total normal load on the tyres, N. */
  totalLoadN: number;
}
/** Rear-axle slip the assist leaves alone (rad): normal cornering stays the driver's. */
export const STABILITY_SLIP_DEADBAND_RAD = 4 * Math.PI / 180;

/** Yaw rate the driver's steering asks for, capped at what the tyres can carry at this speed. */
export function stabilityReferenceYawRate(input: Pick<StabilityInput, 'speedMps' | 'steeringAngleRad' | 'wheelbaseM' | 'tyreGrip'>): number {
  const kinematic = input.speedMps / input.wheelbaseM * Math.tan(input.steeringAngleRad);
  const gripLimit = 0.9 * input.tyreGrip * STANDARD_GRAVITY / Math.max(3, Math.abs(input.speedMps));
  return clamp(kinematic, -gripLimit, gripLimit);
}

/** Yaw moment (N m, positive turns right) from the stability assist. */
export function stabilityYawTorque(input: StabilityInput): number {
  const absSpeed = Math.abs(input.speedMps);
  if (absSpeed < 2) return 0;
  const reference = stabilityReferenceYawRate(input);
  // Rear-axle slip: positive when the tail slides to the right. A turning car's centre of mass
  // always moves a little sideways (more so when parking); the rear axle only does when it slides.
  const rearSlip = Math.atan2(input.lateralSpeedMps - input.rearAxleM * input.yawRate, Math.max(3, absSpeed)) * Math.sign(input.speedMps || 1);
  const excess = Math.sign(rearSlip) * Math.max(0, Math.abs(rearSlip) - STABILITY_SLIP_DEADBAND_RAD);
  const yawRateGain = 3.2, slipGain = 12;
  const demand = input.yawInertia * (yawRateGain * (reference - input.yawRate) + slipGain * excess);
  // One side's brakes at the grip limit, half the track as the lever arm, with a share kept for braking.
  const authority = 0.3 * input.tyreGrip * input.totalLoadN * input.trackM / 2;
  return clamp(demand, -authority, authority) * clamp(absSpeed / 6, 0, 1);
}

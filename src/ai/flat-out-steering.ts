/**
 * Watch mode's steering when it drives flat out (G08 Controls, G06 Physics): an optimal preview controller. It knows how
 * this car answers the wheel at this speed (the same tyre stiffness, mass and stability assist the physics uses) and the
 * bends of its path for the next second and a half, and picks the steering angle that keeps the car on the path with the
 * least error over all of it. It is worked out once per speed and then costs a hundred multiplications a tick.
 */
import type { VehicleDefinition } from '../vehicles';

export const STEERING = {
  /** Control step and number of steps previewed. */
  stepS: 1 / 40, previewSteps: 64,
  /** Cost of being off the path (m), of drifting from it (m/s) and of steering (rad), as squares. */
  offCost: 1, driftCost: .06, steerCost: 60,
  /** Speeds between which gains are blended, m/s. */
  speedStepMps: 5, lowestMps: 10, highestMps: 160,
} as const;

/** Gains at one speed: steer = -(off e + slip vy + turn dpsi + yaw r) + sum(preview[i] * curvature at i steps ahead). */
export interface SteeringGains { off: number; slip: number; turn: number; yaw: number; preview: Float64Array }

type M = number[][];
const mul = (a: M, b: M): M => a.map(row => b[0]!.map((_, j) => row.reduce((sum, v, k) => sum + v * b[k]![j]!, 0)));
const transpose = (a: M): M => a[0]!.map((_, j) => a.map(row => row[j]!));

export function steeringGains(def: VehicleDefinition, speedMps: number, stability: boolean): SteeringGains {
  const v = Math.max(STEERING.lowestMps, speedMps), a = def.wheelbaseM * (1 - def.frontWeightFraction), b = def.wheelbaseM - a, m = def.massKg;
  // Tyre stiffness is shared by load (src/vehicles/dynamics.ts), so by weight distribution.
  const front = 2 * def.corneringStiffnessNPerRad * def.frontWeightFraction, rear = 2 * def.corneringStiffnessNPerRad * (1 - def.frontWeightFraction), inertia = m * (def.lengthM ** 2 + def.widthM ** 2) / 12;
  // The stability assist turns the car towards the yaw rate the wheel asks for (src/vehicles/stability.ts).
  const assist = stability ? 3.2 : 0, h = STEERING.stepS / 8;
  // State: off the path (right), body slip speed, heading error, yaw rate. Input: steering angle. Disturbance: path curvature.
  const A: M = [[0, 1, v, 0], [0, -(front + rear) / (m * v), 0, -v - (a * front - b * rear) / (m * v)], [0, 0, 0, 1], [0, -(a * front - b * rear) / (inertia * v), 0, -(a * a * front + b * b * rear) / (inertia * v) - assist]];
  const B = [0, front / m, 0, a * front / inertia + assist * v / def.wheelbaseM], D = [0, 0, -v, 0];
  // Exact enough discretisation: eight small steps per control step.
  let F: M = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => i === j ? 1 : 0)), G = [0, 0, 0, 0], H = [0, 0, 0, 0];
  const small = A.map((row, i) => row.map((value, j) => (i === j ? 1 : 0) + value * h));
  for (let i = 0; i < 8; i++) { G = small.map((row, r) => row.reduce((sum, value, k) => sum + value * G[k]!, 0) + B[r]! * h); H = small.map((row, r) => row.reduce((sum, value, k) => sum + value * H[k]!, 0) + D[r]! * h); F = mul(small, F); }
  const { offCost, driftCost, steerCost } = STEERING;
  const Q: M = [[offCost, 0, 0, 0], [0, driftCost, driftCost * v, 0], [0, driftCost * v, driftCost * v * v, 0], [0, 0, 0, 0]], Ft = transpose(F);
  let P = Q.map(row => [...row]), K = [0, 0, 0, 0], S = 1;
  for (let pass = 0; pass < 600; pass++) {
    const PF = mul(P, F), PG = P.map(row => row.reduce((sum, value, k) => sum + value * G[k]!, 0));
    // The steering cost is on the angle beyond the one the bend needs, which is all the angle at steady state is for a neutral car.
    S = steerCost + G.reduce((sum, value, k) => sum + value * PG[k]!, 0);
    const next = [0, 1, 2, 3].map(j => G.reduce((sum, value, k) => sum + value * PF[k]![j]!, 0) / S), FPF = mul(Ft, PF);
    P = FPF.map((row, i) => row.map((value, j) => value + Q[i]![j]! - next[i]! * S * next[j]!));
    const moved = Math.max(...next.map((value, j) => Math.abs(value - K[j]!) / (1e-6 + Math.abs(value)))); K = next;
    if (moved < 1e-5) break;
  }
  // Preview: how much each future bend changes the best angle now. steer = -K x - (1/S) G' sum (closed')^i P H curvature[i].
  const closed = F.map((row, i) => row.map((value, j) => value - G[i]! * K[j]!)), closedT = transpose(closed), preview = new Float64Array(STEERING.previewSteps);
  let w = P.map(row => row.reduce((sum, value, k) => sum + value * H[k]!, 0));
  for (let i = 0; i < preview.length; i++) { preview[i] = -G.reduce((sum, value, k) => sum + value * w[k]!, 0) / S; w = closedT.map(row => row.reduce((sum, value, k) => sum + value * w[k]!, 0)); }
  // Whatever bend lies beyond the preview is taken to go on as it ends, so a long bend is held without an offset.
  let rest = 0; for (let i = 0; i < 400; i++) { rest -= G.reduce((sum, value, k) => sum + value * w[k]!, 0) / S; w = closedT.map(row => row.reduce((sum, value, k) => sum + value * w[k]!, 0)); }
  preview[preview.length - 1]! += rest;
  return { off: K[0]!, slip: K[1]!, turn: K[2]!, yaw: K[3]!, preview };
}

// Gains depend only on the vehicle definition, stability setting and speed bin,
// not on actor identity or the road. Reuse expensive solves across drivers.
const sharedGains = new WeakMap<VehicleDefinition, [Map<number, SteeringGains>, Map<number, SteeringGains>]>();
function gainsFor(def: VehicleDefinition, stability: boolean): Map<number, SteeringGains> {
  let pair = sharedGains.get(def);
  if (!pair) { pair = [new Map(), new Map()]; sharedGains.set(def, pair); }
  return pair[stability ? 1 : 0];
}

export class PreviewSteering {
  private gains = new Map<number, SteeringGains>();
  private def: VehicleDefinition | null = null; private stability = false;
  /** Steering angle (rad, positive right) for the car's errors from its path and the path's curvature ahead of it, looked up once for `every` steps. */
  angle(def: VehicleDefinition, stability: boolean, speedMps: number, offM: number, slipMps: number, headingErrorRad: number, yawRate: number, curvatureAhead: (metres: number) => number, every = 1): number {
    if (def !== this.def || stability !== this.stability) { this.gains = gainsFor(def, stability); this.def = def; this.stability = stability; }
    const v = Math.max(STEERING.lowestMps, Math.min(STEERING.highestMps, speedMps)), f = v / STEERING.speedStepMps, i = Math.floor(f), t = f - i;
    const low = this.at(def, stability, i), high = this.at(def, stability, i + 1), mix = (a: number, b: number) => a + (b - a) * t;
    let angle = -(mix(low.off, high.off) * offM + mix(low.slip, high.slip) * slipMps + mix(low.turn, high.turn) * headingErrorRad + mix(low.yaw, high.yaw) * yawRate);
    const step = v * STEERING.stepS;
    for (let k = 0; k < STEERING.previewSteps; k += every) {
      const bend = curvatureAhead((k + every / 2) * step); if (!bend) continue;
      for (let i = k, end = Math.min(k + every, STEERING.previewSteps); i < end; i++) angle += mix(low.preview[i]!, high.preview[i]!) * bend;
    }
    return angle;
  }
  private at(def: VehicleDefinition, stability: boolean, index: number): SteeringGains {
    let g = this.gains.get(index);
    if (!g) { g = steeringGains(def, index * STEERING.speedStepMps, stability); this.gains.set(index, g); }
    return g;
  }
}

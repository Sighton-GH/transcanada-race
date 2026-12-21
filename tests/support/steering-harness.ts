// Headless keyboard-steering harness (G06.03, G08.01, G08.06). Drives the real game input path:
// KeyboardEvent -> InputController.sample (keyboard steering filter) -> stepVehicle via the
// production PhysicsWorld (Rapier) on a synthetic flat plane. The throttle is a harness-side
// speed hold (a stand-in for a player feathering W), so steering is measured at a steady speed.
// Not browser hardware evidence; the "player" for lane changes and curves is a simple model.
import { PhysicsWorld } from '../../src/app/physics-world';
import { InputController } from '../../src/app/input';
import { defaultSettings } from '../../src/app/settings';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../../src/vehicles';
import type { VehicleAssists, VehicleInput } from '../../src/vehicles';

const DT = VEHICLE_FIXED_DT;
const DEG = 180 / Math.PI;
const flat = {
  positions: new Float32Array([-4000, 0, -4000, 4000, 0, -4000, -4000, 0, 4000, 4000, 0, 4000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
type Key = 'left' | 'right' | null;
const CODES = { left: 'KeyA', right: 'KeyD' } as const;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface Sample { t: number; x: number; z: number; heading: number; course: number; speed: number; lateral: number; yawRate: number; steer: number; angle: number; key: Key }

/** One car on the flat plane with the real keyboard controller. */
export class SteeringRig {
  private constructor(readonly world: PhysicsWorld, readonly input: InputController, private targetMps: number) {}
  held: Key = null;
  throttleOn = true;
  t = 0;
  trace: Sample[] = [];

  static async create(carId: string, speedKmh: number, assists: Partial<VehicleAssists> = {}): Promise<SteeringRig> {
    const state = createVehicleState(carId, { x: 0, y: 0.7, z: 0 });
    state.assists = { ...state.assists, ...assists };
    state.speedMps = speedKmh / 3.6;
    const world = await PhysicsWorld.create(flat, null, state);
    const input = new InputController(defaultSettings(), () => undefined, () => undefined);
    input.setEnabled(true);
    const rig = new SteeringRig(world, input, speedKmh / 3.6);
    rig.run(1.5);
    rig.trace = []; rig.t = 0;
    return rig;
  }
  dispose() { this.input.dispose(); this.world.dispose(); }

  press(key: Key) {
    if (key === this.held) return;
    if (this.held) window.dispatchEvent(new KeyboardEvent('keyup', { code: CODES[this.held], bubbles: true }));
    if (key) window.dispatchEvent(new KeyboardEvent('keydown', { code: CODES[key], bubbles: true, cancelable: true }));
    this.held = key;
  }

  /** One 120 Hz game tick, the same order as Game.step: tell the input the speed, sample it, step physics. */
  tick() {
    const s = this.world.state;
    // Same call as Game.step on this branch; older builds only had setSpeed, or nothing.
    const def = getVehicleDefinition(s.definitionId);
    const aware = this.input as unknown as { setSpeed?: (v: number) => void; setMotion?: (m: Record<string, unknown>) => void };
    if (aware.setMotion) aware.setMotion({ speedMps: s.speedMps, lateralSpeedMps: s.lateralSpeedMps, yawRate: s.yawRate, wheelbaseM: def.wheelbaseM, maxSteerRad: def.maxSteerRad, tyreGrip: def.tyreGrip, steeringHelp: s.assists.steering,
      frontWeightFraction: def.frontWeightFraction, corneringStiffnessNPerRad: def.corneringStiffnessNPerRad, massKg: def.massKg,
      totalLoadN: Object.values(s.wheels).reduce((sum, wheel) => sum + wheel.normalLoadN, 0), stability: s.assists.stability });
    else aware.setSpeed?.(s.speedMps);
    const sampled = this.input.sample(DT);
    const throttle = this.throttleOn ? Math.min(1, Math.max(0, 0.25 * (this.targetMps - s.speedMps))) : 0;
    const input: VehicleInput = { throttle, brake: 0, steer: sampled.steer };
    this.world.step(input);
    this.t += DT;
    const v = this.world.body.linvel();
    this.trace.push({ t: this.t, x: s.position.x, z: s.position.z, heading: s.heading, course: Math.atan2(v.x, v.z), speed: s.speedMps,
      lateral: s.lateralSpeedMps, yawRate: s.yawRate, steer: sampled.steer, angle: s.steeringAngleRad, key: this.held });
  }
  run(seconds: number, controller?: (rig: SteeringRig) => Key, decisionS = 0.1) {
    const steps = Math.round(seconds / DT), every = Math.max(1, Math.round(decisionS / DT));
    for (let n = 0; n < steps; n++) {
      if (controller && n % every === 0) this.press(controller(this));
      this.tick();
    }
  }
  /** Body sideslip (deg): angle of the velocity relative to the nose, positive to the right. */
  get betaDeg() { const s = this.world.state; return Math.atan2(s.lateralSpeedMps, Math.max(0.5, Math.abs(s.speedMps))) * DEG; }
  /** Put the settled car into a slide: velocity turned betaDeg to the right of the nose, yawing left. */
  startSlide(betaDeg: number, yawRateRad: number) {
    const body = this.world.body, q = body.rotation(), s = this.world.state, v = Math.hypot(s.speedMps, s.lateralSpeedMps);
    const rot = (x: number, y: number, z: number) => {
      const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
      return { x: x + q.w * tx + q.y * tz - q.z * ty, y: y + q.w * ty + q.z * tx - q.x * tz, z: z + q.w * tz + q.x * ty - q.y * tx };
    };
    const b = betaDeg / DEG, local = { x: v * Math.sin(b), z: v * Math.cos(b) };
    const world = rot(local.x, 0, local.z);
    body.setLinvel({ x: world.x, y: body.linvel().y, z: world.z }, true);
    const up = rot(0, 1, 0);
    body.setAngvel({ x: up.x * yawRateRad, y: up.y * yawRateRad, z: up.z * yawRateRad }, true);
  }
}

/**
 * A simple keyboard player: aims at a point ~1.2 s ahead on a path and decides 10 times a second.
 * It lets a heading error pass while the aim point is within about 0.25 m (0.2 to 0.5 degrees).
 */
export function pursuit(target: (rig: SteeringRig) => { x: number; z: number }, anticipateS = 0.35) {
  return (rig: SteeringRig): Key => {
    const s = rig.world.state, aim = target(rig);
    const dx = aim.x - s.position.x, dz = aim.z - s.position.z;
    const deadbandDeg = Math.min(0.5, Math.max(0.2, Math.atan2(0.25, Math.hypot(dx, dz)) * DEG));
    const desired = Math.atan2(dx, dz);
    const predicted = s.heading + s.yawRate * anticipateS;
    const error = wrap(desired - predicted) * DEG;
    return error > deadbandDeg ? 'right' : error < -deadbandDeg ? 'left' : null;
  };
}

export interface TapResult { peakYawDegS: number; overshootPct: number; headingDeg: number; offsetM: number; settleS: number; peakBetaDeg: number }
/** Straight at speed, one key tap of tapS seconds, then hands off for 4 s. */
export async function tap(carId: string, speedKmh: number, tapS: number): Promise<TapResult> {
  const rig = await SteeringRig.create(carId, speedKmh);
  try {
    const s0 = rig.world.state, h0 = s0.heading, p0 = { ...s0.position };
    rig.press('right'); rig.run(tapS); rig.press(null); rig.run(4);
    const tr = rig.trace, releaseIndex = Math.round(tapS / DT) - 1;
    let peak = 0, peakIndex = 0;
    tr.forEach((s, i) => { if (s.yawRate > peak) { peak = s.yawRate; peakIndex = i; } });
    const after = tr.slice(peakIndex);
    const opposite = Math.max(0, ...after.map(s => -s.yawRate));
    let settleIndex = releaseIndex;
    for (let i = tr.length - 1; i > releaseIndex; i--) if (Math.abs(tr[i]!.yawRate) * DEG > 0.5) { settleIndex = i; break; }
    const end = tr.at(-1)!, oneS = tr[Math.min(tr.length - 1, releaseIndex + Math.round(1 / DT))]!;
    const n0 = { x: Math.cos(h0), z: -Math.sin(h0) };
    return {
      peakYawDegS: peak * DEG, overshootPct: peak > 0 ? 100 * opposite / peak : 0,
      headingDeg: wrap(end.heading - h0) * DEG,
      offsetM: (oneS.x - p0.x) * n0.x + (oneS.z - p0.z) * n0.z,
      settleS: (settleIndex - releaseIndex) * DT,
      peakBetaDeg: Math.max(...tr.map(s => Math.abs(Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * DEG))),
    };
  } finally { rig.dispose(); }
}

export interface PathResult { reachS: number | null; overshootM: number; reversals: number; crossings: number; rmsM: number; maxM: number; pressesPerS: number; peakBetaDeg: number }
function pathStats(rig: SteeringRig, error: (s: Sample) => number, fromS: number) {
  const tr = rig.trace, tail = tr.filter(s => s.t >= fromS);
  // Weaving: sign changes of the path error (0.1 m hysteresis) once the car first got within 0.3 m.
  let crossings = 0, side = 0, arrived = false;
  for (const s of tr) {
    const e = error(s);
    if (!arrived) { arrived = Math.abs(e) < 0.3; if (arrived) side = Math.sign(e); continue; }
    if (Math.abs(e) > 0.1 && Math.sign(e) !== side) { crossings++; side = Math.sign(e); }
  }
  let reversals = 0, last: Key = null, presses = 0, prev: Key = null;
  for (const s of tr) {
    if (s.key && s.key !== prev) presses++;
    if (s.key && last && s.key !== last) reversals++;
    if (s.key) last = s.key; prev = s.key;
  }
  return {
    rmsM: Math.sqrt(tail.reduce((sum, s) => sum + error(s) ** 2, 0) / Math.max(1, tail.length)),
    maxM: Math.max(...tail.map(s => Math.abs(error(s)))), reversals, crossings, pressesPerS: presses / tr.at(-1)!.t,
    peakBetaDeg: Math.max(...tr.map(s => Math.abs(Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * DEG))),
  };
}
/** Move one lane (3.7 m) to the right with taps, then hold the lane. */
export async function laneChange(carId: string, speedKmh: number): Promise<PathResult> {
  const rig = await SteeringRig.create(carId, speedKmh);
  try {
    const s0 = rig.world.state, h0 = s0.heading, p0 = { ...s0.position };
    const n0 = { x: Math.cos(h0), z: -Math.sin(h0) }, f0 = { x: Math.sin(h0), z: Math.cos(h0) };
    const look = Math.max(12, speedKmh / 3.6 * 1.2);
    const lat = (x: number, z: number) => (x - p0.x) * n0.x + (z - p0.z) * n0.z;
    const along = (x: number, z: number) => (x - p0.x) * f0.x + (z - p0.z) * f0.z;
    const ahead = (rig2: SteeringRig) => {
      const p = rig2.world.state.position, a = along(p.x, p.z) + look;
      return { x: p0.x + f0.x * a + n0.x * 3.7, z: p0.z + f0.z * a + n0.z * 3.7 };
    };
    rig.run(10, pursuit(ahead));
    const err = (s: Sample) => lat(s.x, s.z) - 3.7;
    let reachS: number | null = null;
    for (const s of rig.trace) if (Math.abs(err(s)) < 0.3) { if (reachS === null) reachS = s.t; } else reachS = null;
    return { reachS, overshootM: Math.max(0, ...rig.trace.map(err)), ...pathStats(rig, err, 6) };
  } finally { rig.dispose(); }
}
/** Hold a right-hand 1000 m radius curve with taps for 20 s. */
export async function curve(carId: string, speedKmh: number, radiusM = 1000): Promise<PathResult> {
  const rig = await SteeringRig.create(carId, speedKmh);
  try {
    const s0 = rig.world.state, h0 = s0.heading;
    const c = { x: s0.position.x + Math.cos(h0) * radiusM, z: s0.position.z - Math.sin(h0) * radiusM };
    const look = Math.max(12, speedKmh / 3.6 * 1.2);
    const ahead = (rig2: SteeringRig) => {
      const p = rig2.world.state.position, phi = Math.atan2(p.z - c.z, p.x - c.x) - look / radiusM;
      return { x: c.x + radiusM * Math.cos(phi), z: c.z + radiusM * Math.sin(phi) };
    };
    rig.run(20, pursuit(ahead));
    const err = (s: Sample) => radiusM - Math.hypot(s.x - c.x, s.z - c.z);
    return { reachS: null, overshootM: 0, ...pathStats(rig, err, 5) };
  } finally { rig.dispose(); }
}

export interface SlideResult { maxBetaDeg: number; recoverS: number | null; spun: boolean; headingDeg: number }
/** 15 degree tail-out slide (yawing further out at 8.6 deg/s), throttle lifted; with or without countersteer taps. */
export async function slide(carId: string, speedKmh: number, countersteer: boolean, betaDeg = 15, assists: Partial<VehicleAssists> = {}): Promise<SlideResult> {
  const rig = await SteeringRig.create(carId, speedKmh, assists);
  try {
    const h0 = rig.world.state.heading;
    rig.throttleOn = false;
    rig.startSlide(betaDeg, -0.15);
    const player = (r: SteeringRig): Key => !countersteer ? null : r.betaDeg > 3 ? 'right' : r.betaDeg < -3 ? 'left' : null;
    rig.run(6, player);
    const beta = (s: Sample) => Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * DEG;
    let recoverS: number | null = null;
    for (const s of rig.trace) if (Math.abs(beta(s)) < 2 && Math.abs(s.yawRate) * DEG < 2) { if (recoverS === null) recoverS = s.t; } else recoverS = null;
    const maxBetaDeg = Math.max(...rig.trace.map(s => Math.abs(beta(s))));
    return { maxBetaDeg, recoverS, spun: maxBetaDeg > 45, headingDeg: wrap(rig.trace.at(-1)!.heading - h0) * DEG };
  } finally { rig.dispose(); }
}

export interface LiftResult { yawGainPct: number; betaChangeDeg: number }
/** Holding a key in a steady turn, the throttle is lifted: how much does the car tighten or step out? */
export async function liftOff(carId: string, speedKmh: number): Promise<LiftResult> {
  const rig = await SteeringRig.create(carId, speedKmh);
  try {
    rig.press('right'); rig.run(2.5);
    const before = rig.trace.at(-1)!, betaBefore = rig.betaDeg;
    rig.throttleOn = false; rig.run(1.5);
    const after = rig.trace.slice(-Math.round(1.5 / DT));
    const peakYaw = Math.max(...after.map(s => s.yawRate)), peakBeta = Math.max(...after.map(s => Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * DEG));
    return { yawGainPct: 100 * (peakYaw - before.yawRate) / Math.max(1e-6, Math.abs(before.yawRate)), betaChangeDeg: peakBeta - betaBefore };
  } finally { rig.dispose(); }
}

/** Full lock held at parking speed: radius of the driven path (m). */
export async function uTurnRadius(carId: string, speedKmh = 10): Promise<number> {
  const rig = await SteeringRig.create(carId, speedKmh);
  try {
    rig.press('right'); rig.run(8);
    const tail = rig.trace.slice(-Math.round(3 / DT));
    let turned = 0, distance = 0;
    for (let i = 1; i < tail.length; i++) {
      turned += Math.abs(wrap(tail[i]!.course - tail[i - 1]!.course));
      distance += Math.hypot(tail[i]!.x - tail[i - 1]!.x, tail[i]!.z - tail[i - 1]!.z);
    }
    return distance / Math.max(1e-6, turned);
  } finally { rig.dispose(); }
}

export interface CarFeel { car: string; speeds: Record<string, {
  tap02: TapResult; tap03: TapResult; tap10: TapResult; lane: PathResult; curve: PathResult;
  slideFree: SlideResult; slideCounter: SlideResult; lift: LiftResult;
}>; uTurnM: number }
export async function measureCar(carId: string, speedsKmh: readonly number[] = [50, 100, 130]): Promise<CarFeel> {
  const speeds: CarFeel['speeds'] = {};
  for (const v of speedsKmh) {
    speeds[v] = {
      tap02: await tap(carId, v, 0.2), tap03: await tap(carId, v, 0.3), tap10: await tap(carId, v, 1.0),
      lane: await laneChange(carId, v), curve: await curve(carId, v),
      slideFree: await slide(carId, v, false), slideCounter: await slide(carId, v, true), lift: await liftOff(carId, v),
    };
  }
  return { car: carId, speeds, uTurnM: await uTurnRadius(carId) };
}

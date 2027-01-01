import { shoulderWeight } from './scene-line';
import type { Bypass } from './verge';
/**
 * Watch mode's flat-out driver (G06 Physics, G08 Controls, G09 Opponents): plans a path and a speed for the next few
 * hundred metres about thirty times a second, and steers, accelerates and brakes along them every physics tick.
 *
 * - Path: the smoothest line over the paved width (flat-out-line.ts), bent round other road users. Where each one will
 *   be when this car gets there decides which side is open; a search over the road's width finds a way through several
 *   at once, and the path is then the smoothest one inside the gaps.
 * - Speed: as fast as the tyres hold in every bend and over every crest and dip of that path, braking as late as they
 *   allow. The limits come from the car's own grip, downforce, weight and springs, as the physics computes them.
 * - Steering: flat-out-steering.ts.
 *
 * It only produces throttle, brake, steer and nitro. The car has the player's power; the extra grip and downforce it has in
 * watch mode come with the physics step (autodrive-help.ts), and it plans with them once they are all there.
 */
import type { RouteFollowerControl, RouteFollowerObstacle } from './physical-agents';
import { FlatOutLine, GRID_M, LOAD_SPEEDS, ROAD_USE, smoothOffsets } from './flat-out-line';
import { PreviewSteering } from './flat-out-steering';
import { GRAVITY, compoundGrip, getVehicleDefinition, helpedDefinition, steeringAssistFactor } from '../vehicles';
import { PEAK_SLIP_RATIO } from '../vehicles/dynamics';
import { limpFactors } from '../vehicles/limp';
import type { VehicleDefinition, VehicleState } from '../vehicles';
import type { WorldRoute } from '../world/route';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));

export const DRIVE = {
  /** Share of the tyres' grip planned in a bend, and for braking (the rest is for corrections). */
  bendShare: .86, brakeShare: .78,
  /** Ticks between plans. */
  planTicks: 4,
  /** Farthest it plans, metres. */
  planMaxM: 1400,
  /** Rejoining the line after a dodge or a hand-back takes about this long. */
  rejoinS: 1.1,
  /**
   * Metres wide of its path in a hard bend before it eases off, and by how much (m/s per metre): first only off the throttle, as
   * braking takes from the grip the front tyres need to come back. Further out than wideBrakeM it brakes too.
   */
  wideM: .2, wideEase: 14, wideEaseMaxMps: .5, wideBrakeM: .5,
  /** Speed cap while off the pavement. */
  offRoadMps: 28,
  /** Beyond this far from the road's edge it drives straight back, instead of by a plan made for the road. */
  farOutM: 14,
  homeMps: 15,
  /** Path search round other cars: how far ahead in time, across-road step, fastest sideways move planned. */
  lookS: 7, cellM: .4, sidewaysMps: 5.5,
  /** Gap beside another car: never less than, taken only for want of a wider way, and wished for where there is room. */
  sideClearM: .3, sideTightM: .5, sideWishM: .9,
  /** Seconds before reaching a car after which it changes the side it passes on only if that side closes. */
  settleS: 2.5,
  /** Sideways acceleration counted on to get across, off a straight path, as a share of the tyres' grip. */
  acrossShare: .85,
  /** Share of that sideways grip the path across the road may ask for: the rest is for holding the bend it is in. */
  acrossBendShare: .8,
  /** Room kept before and behind another car while crossing its path, and more per m/s of closing speed (seconds). */
  endClearM: 5, endClearS: .12,
  /** Braking behind a car it cannot pass, m/s2 per unit grip. */
  followBrake: 7.5,
  /** Room left behind a standing car it cannot pass yet: enough to steer round it from rest. */
  standOffM: 17,
  /** The next stretch of its path is fixed, so from rest it drives about this far before it steers off it. */
  slowToTurnM: 8,
  /** This much too fast to stop behind a car (m/s), it goes through a narrower gap instead, if there is one. */
  lateMps: 4,
  /** Slower speeds tried (as shares of the current one) to let a gap open before braking behind a car. */
  waitShares: [.88, .75, .6] as readonly number[],
} as const;

/** The road's direction changes by more than this (cosine of 0.2 rad) within two grid points only where its centre jumps. */
const JUMP_COS = .98;

interface Plan {
  first: number; n: number;
  offset: Float64Array; x: Float64Array; z: Float64Array; nx: Float64Array; nz: Float64Array;
  heading: Float64Array; curvature: Float64Array; speed: Float64Array;
}
/** `gainMps2`: how fast it is speeding up (or braking, negative) along the road it travels. */
interface Mover { other: RouteFollowerObstacle; sidewaysMps: number; gainMps2: number }
/** How far a car goes in the next t seconds, if it keeps speeding up or braking for a few of them. */
function travel({ other, gainMps2 }: Mover, t: number): number {
  const v = Math.max(0, other.speedMps), held = Math.min(t, 3, gainMps2 < -.1 ? v / -gainMps2 : 3);
  return v * held + gainMps2 * held * held / 2 + Math.max(0, v + gainMps2 * held) * (t - held);
}

export interface FlatOutContext { bypass?:Bypass; progressM: number; endM: number; elapsedS: number; grip?: number; obstacles: readonly RouteFollowerObstacle[]; /** Speed to stay under, slowing now if above it (before a fuel stop). */ maxMps?: number;
  /** One lane is open through a shared closure here: the path stays in it between these two chainages. */
  laneRange?: { fromM: number; toM: number; offsetM: number };
  /** The car has all of the autopilot's extra grip, downforce and spring rate (autodrive-help.ts). */
  helped?: boolean }
export interface FlatOutStep extends RouteFollowerControl { dodging: boolean; pathOffsetM: number }

export class FlatOutDriver {
  private line: FlatOutLine | null = null;
  private readonly steering = new PreviewSteering();
  private plan: Plan | null = null;
  private sincePlan = 0;
  private capMps = Infinity;
  private dodging = false;
  /** The side (-1 left, 1 right) it is passing each car on. */
  private sides = new Map<string, -1 | 1>();
  private readonly seen = new Map<string, { offsetM: number; atS: number; sidewaysMps: number; speedMps: number; gainMps2: number }>();

  reset(): void { this.plan = null; this.sincePlan = 0; this.capMps = Infinity; this.dodging = false; this.seen.clear(); this.sides.clear(); }
  roadLine(route: WorldRoute, def: VehicleDefinition): FlatOutLine {
    if (!this.line || this.line.route !== route || this.line.def !== def) { this.line = new FlatOutLine(route, def); this.plan = null; }
    return this.line;
  }

  step(state: VehicleState, route: WorldRoute, context: FlatOutContext, lateralM: number): FlatOutStep {
    const def = helpedDefinition(getVehicleDefinition(state.definitionId), context.helped ? 1 : 0), line = this.roadLine(route, def), speed = Math.max(0, state.speedMps);
    const car = carLimits(state, def, context.grip ?? 1);
    const halfRoad = route.sample(context.progressM).width / 2;
    if (!this.plan || ++this.sincePlan >= DRIVE.planTicks || context.progressM > (this.plan.first + this.plan.n - 12) * GRID_M) {
      this.replan(state, line, context, speed, car, lateralM); this.sincePlan = 0;
    }
    line.prepare(Math.ceil((context.progressM + DRIVE.planMaxM + speed * 3) / GRID_M));
    const plan = this.plan!, at = clamp(context.progressM / GRID_M - plan.first, 0, plan.n - 1.001);
    const read = (values: Float64Array, f: number) => { const g = clamp(f, 0, plan.n - 1.001), i = Math.floor(g), t = g - i; return values[i]! * (1 - t) + values[i + 1]! * t; };
    const i = Math.floor(at), t = at - i, px = read(plan.x, at), pz = read(plan.z, at), heading = plan.heading[i]! + wrap(plan.heading[i + 1]! - plan.heading[i]!) * t;
    const right = { x: Math.cos(heading), z: -Math.sin(heading) }, off = (state.position.x - px) * right.x + (state.position.z - pz) * right.z, turned = wrap(state.heading - heading);

    // Speed: the plan a moment ahead, never more than the slides and other cars allow.
    const offRoad = Math.abs(lateralM) > halfRoad + 4.2;
    let target = Math.min(read(plan.speed, at + speed * .05 / GRID_M), this.capMps, context.maxMps ?? Infinity, offRoad ? DRIVE.offRoadMps : Infinity);
    if (Math.abs(off) > 1.2) target = Math.min(target, Math.max(12, speed - (Math.abs(off) - 1.2) * 2));
    // Running wide in a hard bend: the tyres are past what was planned, so ease off until they pull it back.
    const bending = read(plan.curvature, at), wide = -off * Math.sign(bending) - DRIVE.wideM;
    if (wide > 0 && speed * speed * Math.abs(bending) > .5 * car.mu * GRAVITY) target = Math.min(target, speed - Math.min(wide * DRIVE.wideEase, DRIVE.wideEaseMaxMps + Math.max(0, wide - DRIVE.wideBrakeM) * DRIVE.wideEase));
    if (Math.abs(turned) > 1.25) target = Math.min(target, 3);
    // Thrown far out onto open ground: aim at the road ahead at a steady pace, slower while it still has to turn round.
    const outM = Math.abs(lateralM) - halfRoad - DRIVE.farOutM, home = outM > 0 ? route.sample(Math.min(route.length, context.progressM + 12 + Math.abs(lateralM) * .7)) : null;
    const homeX = home ? home.x - state.position.x : 0, homeZ = home ? home.z - state.position.z : 0;
    const homeAcross = homeX * Math.cos(state.heading) - homeZ * Math.sin(state.heading), homeAhead = homeX * Math.sin(state.heading) + homeZ * Math.cos(state.heading);
    if (home) target = Math.min(this.capMps, context.maxMps ?? Infinity, Math.abs(Math.atan2(homeAcross, homeAhead)) > .6 ? 6 : DRIVE.homeMps, Math.sqrt(64 + 4 * outM));
    if (state.destroyed) target = 0;

    // Steering.
    let angle: number;
    if (home) angle = Math.atan(def.wheelbaseM * 2 * homeAcross / Math.max(9, homeX * homeX + homeZ * homeZ)) + clamp(Math.atan2(homeAcross, homeAhead), -.5, .5) * .5;
    else if (speed > 9 && Math.abs(turned) < .6 && Math.abs(off) < 8) {
      angle = this.steering.angle(def, state.assists.stability, speed, clamp(off, -2.5, 2.5), state.lateralSpeedMps, turned, state.yawRate, m => read(plan.curvature, at + m / GRID_M));
    } else {
      const ahead = clamp(7 + speed * .5, 7, 40), f = at + ahead / GRID_M, dx = read(plan.x, f) - state.position.x, dz = read(plan.z, f) - state.position.z;
      const across = dx * Math.cos(state.heading) - dz * Math.sin(state.heading);
      angle = Math.atan(def.wheelbaseM * 2 * across / Math.max(9, dx * dx + dz * dz));
    }
    const loads = state.wheels, front = loads.frontLeft.normalLoadN + loads.frontRight.normalLoadN, rear = loads.rearLeft.normalLoadN + loads.rearRight.normalLoadN;
    if (speed > 12) {
      // Past their best slip angle the front tyres only wash wide, so never ask them for more.
      const travel = Math.atan2(state.lateralSpeedMps + def.wheelbaseM * (1 - def.frontWeightFraction) * state.yawRate, speed);
      const peak = clamp(PEAK_SLIP_RATIO * car.mu * (front + rear) / (2 * def.corneringStiffnessNPerRad), .015, .2) * .92;
      angle = clamp(angle, travel - peak, travel + peak);
    }
    const lock = def.maxSteerRad * (state.assists.steering ? steeringAssistFactor(speed) : 1), steer = clamp(angle / lock, -1, 1);

    // Pedals: follow the planned speed, with the slowing down it asks for fed forward, inside what cornering leaves.
    const slope = home ? 0 : (read(plan.speed, at + 1.2) - read(plan.speed, at + .2)) / GRID_M, planned = Math.min(0, slope * speed), error = target - speed;
    const drag = .5 * 1.225 * def.dragAreaM2 * speed * speed / def.massKg + .12, turning = home ? 0 : Math.abs(speed * read(plan.curvature, at)), sideN = def.massKg * speed * turning;
    // A path sharper than the tyres can follow (a car cutting in) still leaves them half their grip to slow down with.
    const spare = (loadN: number, share: number) => { const hold = loadN * car.mu * .97; return Math.sqrt(hold * hold - Math.min(hold * .85, sideN * share) ** 2); };
    const frontSpare = spare(front, def.frontWeightFraction), rearSpare = spare(rear, 1 - def.frontWeightFraction);
    let brake = 0, throttle = 0;
    const slowing = error < .4 ? Math.max(0, -planned - error * 4 - drag) : 0;
    if (slowing > .15) brake = clamp(slowing * def.massKg / (def.maxBrakeForceN * car.brakes), 0, Math.min(1, Math.min(frontSpare * .94 / state.tuning.brakeBias, rearSpare * .88 / (1 - state.tuning.brakeBias)) / def.maxBrakeForceN));
    else {
      const ratio = (def.gearRatios[state.gear - 1] ?? 1) * def.finalDrive * state.tuning.finalDrive;
      let drive = Math.min(def.peakTorqueNm * ratio * .95 / def.wheelRadiusM, def.peakPowerW * .95 / Math.max(1, speed)) * state.tuning.power;
      if (def.propulsion === 'hybrid' && def.gearRatios.length === 1 && state.batteryKwh > 0) drive = Math.max(drive, 16000 * clamp(1 - speed / 50, 0, 1));
      const grip = (def.drivetrain === 'awd' ? frontSpare + rearSpare : rearSpare) / Math.max(1, drive);
      throttle = state.destroyed ? 0 : clamp(error * .8 + (drag + Math.max(-1, slope * speed)) * def.massKg / Math.max(1, drive), 0, Math.min(1, grip));
    }
    if (target < .05 && speed < .5) brake = 1;
    return { input: { throttle: brake > .02 ? 0 : throttle, brake, steer, performanceMode: true }, targetSpeedMps: target, curvaturePerM: Math.abs(read(plan.curvature, at + 2)), laneErrorM: off, nearestGapM: this.nearestGapM, dodging: this.dodging, pathOffsetM: read(plan.offset, at) };
  }
  private nearestGapM = Infinity;

  private replan(state: VehicleState, line: FlatOutLine, context: FlatOutContext, speed: number, car: CarLimits, lateralM: number): void {
    const def = line.def, here = context.progressM / GRID_M, first = Math.max(0, Math.floor(here) - 2), old = this.plan;
    const reach = clamp(speed * speed / (2 * GRAVITY * Math.max(.2, car.mu) * .6) + speed * 1.8 + 80, 200, DRIVE.planMaxM), n = Math.max(8, Math.min(line.count - first, Math.ceil(reach / GRID_M) + 4));
    const make = () => new Float64Array(n), x = make(), z = make(), nx = make(), nz = make(), low = make(), high = make(), wish = make(), bend = make(), offset = make();
    const chunks: ReturnType<FlatOutLine['at']>[] = [];
    for (let i = 0; i < n; i++) {
      const at = line.at(first + i), c = at.chunk, k = at.k; chunks.push(at);
      x[i] = c.x[k]!; z[i] = c.z[k]!; nx[i] = c.nx[k]!; nz[i] = c.nz[k]!; low[i] = c.low[k]!; high[i] = c.high[k]!; wish[i] = c.offset[k]!; bend[i] = c.bend[k]!;
      if(context.bypass){
        const weight=shoulderWeight(context.bypass,(first+i)*GRID_M);
        const goal=context.bypass.vergeM??clamp(context.bypass.laneTargetM??high[i]!,low[i]!,high[i]!);
        high[i]=high[i]!+Math.max(0,goal-high[i]!)*weight;
        wish[i]=wish[i]!+(goal-wish[i]!)*weight;
        if(context.bypass.vergeM&&weight===1)low[i]=goal-.32;
      }
    }
    // Through a shared closure's one open lane the path stays in that lane: the closed lane is not a way past.
    if (context.laneRange) {
      const { fromM, toM, offsetM } = context.laneRange;
      for (let i = 0; i < n; i++) {
        const s = (first + i) * GRID_M;
        if (s < fromM || s > toM) continue;
        low[i] = Math.min(Math.max(low[i]!, offsetM - .55), high[i]!);
        high[i] = Math.max(Math.min(high[i]!, offsetM + .55), low[i]!);
      }
    }
    // The path starts where the last one is, or from the car itself after a knock or a hand-back.
    const keep = old && old.first <= first && first + 4 <= old.first + old.n, held = 4;
    const oldAt = (i: number) => old!.offset[first + i - old!.first]!;
    const travelling = speed > 3 ? state.heading + Math.atan2(state.lateralSpeedMps, speed) : state.heading;
    const strayed = !keep || this.strayed(old!, state, here);
    if (strayed) {
      const road = Math.atan2(-nz[Math.min(2, n - 1)]!, nx[Math.min(2, n - 1)]!), going = road + clamp(wrap(travelling - road), -.35, .35), gx = Math.sin(going), gz = Math.cos(going);
      // Straight on from the car, across each point's own cross-section.
      for (let i = 0; i < Math.min(held, n); i++) offset[i] = ((state.position.x - x[i]!) * gz - (state.position.z - z[i]!) * gx) / (nx[i]! * gz - nz[i]! * gx);
    } else for (let i = 0; i < Math.min(held, n); i++) offset[i] = oldAt(i);

    // Speeds along the line itself give the times at which it reaches each point.
    const chunkSpeeds = (curvature: Float64Array) => this.speeds(chunks, curvature, state, car, def, context, first, n);
    const lineCurve = make(); for (let i = 1; i < n - 1; i++) lineCurve[i] = (bend[i]! + wish[i - 1]! - 2 * wish[i]! + wish[i + 1]!) / (GRID_M * GRID_M);
    lineCurve[0] = lineCurve[1]!; lineCurve[n - 1] = lineCurve[n - 2]!;
    this.capMps = Infinity; this.nearestGapM = Infinity; this.dodging = false;
    // Sideways acceleration its tyres can give, pressed down by its wings at that speed.
    const across = (v: number) => car.mu * (GRAVITY + .5 * 1.225 * def.downforceAreaM2 * car.aero / def.massKg * v * v);
    const movers = this.watch(context, def, speed);
    if (movers.length) {
      const pace = chunkSpeeds(lineCurve), times = make(); let v = Math.max(4, speed);
      const push = Math.min(6, car.powerPerKg / Math.max(20, speed) * .8), slow = GRAVITY * car.mu * .7, most = context.maxMps ?? Infinity;
      for (let i = 0; i < n; i++) {
        const s = (first + i) * GRID_M - context.progressM;
        if (i > 0 && s > 0) { v = Math.max(4, Math.sqrt(Math.max(0, v * v - 2 * slow * GRID_M)), Math.min(pace[i]!, most, Math.sqrt(v * v + 2 * push * GRID_M))); times[i] = times[i - 1]! + Math.min(GRID_M, s) / v; }
      }
      let found = this.search(movers, context, def, first, n, times, low, high, wish, bend, offset, speed, across(speed), old);
      if (found.blocked) {
        for (const share of DRIVE.waitShares) {
          const slower = times.map(time => time / share), other = this.search(movers, context, def, first, n, slower, low, high, wish, bend, offset, speed * share, across(speed * share), old);
          if (!other.blocked) { found = other; this.capMps = Math.max(8, speed * share); break; }
        }
      }
      if (found.blocked) {
        // No way through yet: come up behind the cars in the way, at their speed.
        for (const { other, gainMps2 } of found.blocked) {
          const gap = other.progressM - context.progressM - (def.lengthM + other.lengthM) / 2; if (gap < 0) continue;
          this.capMps = Math.min(this.capMps, Math.max(0, other.speedMps * other.direction + Math.min(0, gainMps2)) + this.behind(gap - 1, car, standing(other) ? DRIVE.standOffM : 3));
        }
      }
      // In a shared closure's one open lane a car standing ahead is waited behind: there is no way round it in the lane.
      let heldBehind = false;
      if (context.laneRange) for (const { other } of movers) {
        if (!standing(other) || other.direction < 0) continue;
        const gap = other.progressM - context.progressM - (def.lengthM + other.lengthM) / 2;
        if (gap > -1 && gap < 140 && Math.abs(other.laneOffsetM - context.laneRange.offsetM) < 2.4) { heldBehind = true; this.capMps = Math.min(this.capMps, this.behind(gap, car, DRIVE.standOffM)); }
      }
      if (found.blocked && !heldBehind && speed > this.capMps + DRIVE.lateMps) {
        // Too late to stop behind them (someone closed the gap it was going for): slip through what is left of it, sooner than brake into them.
        const squeezed = this.search(movers, context, def, first, n, times, low, high, wish, bend, offset, speed, across(speed), old, true);
        if (!squeezed.blocked) { found = squeezed; this.capMps = Infinity; }
      }
      // A car it is not beside or about to meet keeps the side chosen before, until it is out of reach.
      for (const [id, side] of found.sides) this.sides.set(id, side);
      for (const id of this.sides.keys()) if (!this.seen.has(id)) this.sides.delete(id);
      low.set(found.low); high.set(found.high); this.dodging = found.dodging;
    }
    const settled = !this.dodging && !strayed && Math.max(...Array.from({ length: Math.min(held, n) }, (_, i) => Math.abs(offset[i]! - wish[i]!))) < .03;
    if (settled) offset.set(wish.subarray(Math.min(held, n)), Math.min(held, n));
    else {
      const pull = make().fill(clamp((GRID_M / Math.max(12, speed * DRIVE.rejoinS)) ** 4, 2e-6, .2));
      smoothOffsets(n, bend, low, high, wish, pull, offset, Math.min(held, n), 14);
    }
    // A move across the road at speed is a shallow S: its curvature is held to what the tyres can do there
    // (v^2 * curvature <= bendShare * grip), so a dodge at 370 km/h does not ask for 6 g and slide off the road.
    const kMax = DRIVE.acrossShare * across(speed) * DRIVE.acrossBendShare / Math.max(1, speed * speed), bendMax = kMax * GRID_M * GRID_M;
    for (let pass = 0; pass < 8; pass++) {
      let worst = 0;
      for (let i = Math.max(1, held); i < n - 1; i++) {
        // Measured from the road's own line: a step in its centre is not a bend the tyres must hold, a dodge is.
        // Only a real move across the road (half a metre or more off the line) is held back; a squeeze past a car at
        // speed is a few centimetres and stays as sharp as the driver can make it.
        if (Math.abs(offset[i]! - wish[i]!) < 1.2) continue;
        const d = (offset[i + 1]! - wish[i + 1]!) - 2 * (offset[i]! - wish[i]!) + (offset[i - 1]! - wish[i - 1]!), over = Math.abs(d) - bendMax;
        if (over > 0) { offset[i]! += Math.sign(d) * over * .5; worst = Math.max(worst, over); }
      }
      if (worst < 1e-3) break;
    }
    const plan: Plan = { first, n, offset, x: make(), z: make(), nx, nz, heading: make(), curvature: make(), speed: make() };
    for (let i = 0; i < n; i++) { plan.x[i] = x[i]! + nx[i]! * offset[i]!; plan.z[i] = z[i]! + nz[i]! * offset[i]!; }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); plan.heading[i] = Math.atan2(plan.x[b]! - plan.x[a]!, plan.z[b]! - plan.z[a]!);
      if (i > 0 && i < n - 1) plan.curvature[i] = (bend[i]! + offset[i - 1]! - 2 * offset[i]! + offset[i + 1]!) / (GRID_M * GRID_M);
    }
    plan.curvature[0] = plan.curvature[1]!; plan.curvature[n - 1] = plan.curvature[n - 2]!;
    plan.speed = chunkSpeeds(plan.curvature);
    this.plan = plan;
    // The first points of the path are fixed, so the search leaves out cars that close: never run into one of those.
    for (const { other, gainMps2 } of movers) {
      const gap = other.progressM - context.progressM - (def.lengthM + other.lengthM) / 2, there = clamp(Math.round((other.progressM - other.lengthM / 2) / GRID_M) - first, 0, n - 1);
      if (other.direction < 0 || gap < -1 || gap > 20) continue;
      const beside = Math.min(Math.abs(offset[there]! - other.laneOffsetM), Math.abs(offset[Math.min(n - 1, there + 1)]! - other.laneOffsetM));
      // From rest: gently until it is out from behind a standing car, so the car can follow the path round it.
      if (standing(other) && gap > 0 && speed < 15 && Math.abs(lateralM - other.laneOffsetM) < (def.widthM + other.widthM) / 2 + DRIVE.sideClearM) this.capMps = Math.min(this.capMps, 7);
      if (beside < (def.widthM + other.widthM) / 2) this.capMps = Math.min(this.capMps, Math.max(0, other.speedMps + Math.min(0, gainMps2)) + this.behind(gap, car));
      if (standing(other) && gap > -1 && !this.canClear(state, def, car, other, lateralM, wrap(travelling - Math.atan2(-nz[there]!, nx[there]!)), Math.max(0, gap))) this.capMps = Math.min(this.capMps, this.behind(gap, car, DRIVE.standOffM));
    }
  }
  /** Whether it can still steer past either side of a standing car this far ahead: just over half of what full lock (or the tyres, at speed) could do, since it speeds up meanwhile. */
  private canClear(state: VehicleState, def: VehicleDefinition, car: CarLimits, other: RouteFollowerObstacle, lateralM: number, turned: number, gapM: number): boolean {
    const bend = Math.min(Math.tan(def.maxSteerRad) / def.wheelbaseM, DRIVE.acrossShare * car.mu * GRAVITY / Math.max(1, state.speedMps ** 2)), free = Math.max(0, gapM - DRIVE.slowToTurnM), across = .5 * (free * free * bend / 2 + free * bend * def.wheelbaseM / 2);
    return [-1, 1].some(side => (def.widthM + other.widthM) / 2 + DRIVE.sideClearM - side * (lateralM - other.laneOffsetM) <= across + side * gapM * Math.tan(clamp(turned, -.8, .8)));
  }
  /** The car is no longer on a plan's path, measured across the road from the point behind it. Where the road's centre
   * jumps sideways its cross-sections swing round, so there it is measured across the path itself. */
  private strayed(plan: Plan, state: VehicleState, here: number): boolean {
    const at = clamp(here - plan.first, 0, plan.n - 1.001), i = Math.floor(at), t = at - i; let jump = false;
    for (let k = Math.max(0, i - 2); k <= Math.min(plan.n - 1, i + 2); k++) if (plan.nx[k]! * plan.nx[i]! + plan.nz[k]! * plan.nz[i]! < JUMP_COS) jump = true;
    if (!jump) return Math.abs((state.position.x - plan.x[i]!) * plan.nx[i]! + (state.position.z - plan.z[i]!) * plan.nz[i]!) > 1.6;
    const heading = plan.heading[i]! + wrap(plan.heading[i + 1]! - plan.heading[i]!) * t;
    return Math.abs((state.position.x - plan.x[i]! * (1 - t) - plan.x[i + 1]! * t) * Math.cos(heading) - (state.position.z - plan.z[i]! * (1 - t) - plan.z[i + 1]! * t) * Math.sin(heading)) > 1.6;
  }
  /** How much faster than a car ahead it may close, to stop closing `offM` metres behind it. */
  private behind(gapM: number, car: CarLimits, offM = 3): number { const room = Math.max(0, gapM - offM); return Math.min(Math.sqrt(2 * DRIVE.followBrake * car.mu * .75 * room), 2 * room); }

  /** The fastest speed at each point that still lets it slow for everything after it. */
  private speeds(chunks: ReturnType<FlatOutLine['at']>[], curvature: Float64Array, state: VehicleState, car: CarLimits, def: VehicleDefinition, context: FlatOutContext, first: number, n: number): Float64Array {
    const out = new Float64Array(n), L = LOAD_SPEEDS.length, down = .5 * 1.225 * def.downforceAreaM2 * car.aero / def.massKg;
    // Leaning in a bend lowers the outer side of the floor: metres per m/s2 of cornering (stiffer springs lean less).
    const lean = def.massKg * def.cogHeightM / (def.trackM * 2 * def.springRateNPerM * state.tuning.suspension * 1.15) * def.widthM * .455 / (def.trackM / 2);
    const top = def.boostedEnvelopeMps * car.topSpeed;
    for (let i = 0; i < n; i++) {
      const { chunk, k } = chunks[i]!, bend = Math.abs(curvature[i]!), row = k * L;
      let v = Math.min(top, chunk.crestMps[k]!), lastHold = 1, lastRoom = 1;
      // Up through the speeds until the tyres let go or the floor would touch.
      for (let l = 0; l < L; l++) {
        const u = LOAD_SPEEDS[l]!, side = u * u * bend, hold = DRIVE.bendShare * car.mu * (Math.max(0, chunk.load[row + l]!) * GRAVITY + down * u * u) - side, room = chunk.room[row + l]! - ROAD_USE.floorClearM - lean * side;
        if (hold < 0 || room < 0) {
          if (l === 0) v = Math.min(v, hold < 0 ? Math.sqrt(DRIVE.bendShare * car.mu * GRAVITY * clamp(chunk.load[row]!, .5, 1.3) / bend) : 24);
          else { const was = LOAD_SPEEDS[l - 1]!, t = Math.min(hold < 0 ? lastHold / (lastHold - hold) : 1, room < 0 ? lastRoom / (lastRoom - room) : 1); v = Math.min(v, was + (u - was) * t); }
          break;
        }
        lastHold = hold; lastRoom = room; if (u >= v) break;
      }
      out[i] = v;
    }
    const endM = context.endM - .05;
    for (let i = n - 1; i >= 0; i--) {
      const s = (first + i) * GRID_M; if (s >= endM) { out[i] = 0; continue; }
      if (i === n - 1) continue;
      const v = out[i + 1]!, { chunk, k } = chunks[i]!;
      const held = car.mu * (clamp(chunk.load[k * L + Math.max(0, Math.min(L - 1, Math.round((v - 30) / 15)))]!, .3, 1.2) * GRAVITY + down * v * v), side = v * v * Math.abs(curvature[i]!);
      const slowing = Math.min(def.maxBrakeForceN * car.brakes / def.massKg, DRIVE.brakeShare * Math.sqrt(Math.max(.06 * held * held, held * held - side * side))) + .5 * 1.225 * def.dragAreaM2 * v * v / def.massKg + GRAVITY * chunk.grade[k]!;
      out[i] = Math.min(out[i]!, Math.sqrt(v * v + 2 * Math.max(.8, slowing) * Math.min(GRID_M, endM - s)));
    }
    return out;
  }

  /** Other road users within reach, with how fast each is moving across the road. */
  private watch(context: FlatOutContext, def: VehicleDefinition, speed: number): Mover[] {
    const movers: Mover[] = [], live = new Set<string>();
    for (const other of context.obstacles) {
      const gap = other.progressM - context.progressM, half = (def.lengthM + other.lengthM) / 2, closing = speed - other.speedMps * other.direction;
      if (gap < -half - 25 || gap > 60 + Math.max(30, speed + Math.max(0, -other.speedMps * other.direction)) * DRIVE.lookS) continue;
      live.add(other.id);
      const was = this.seen.get(other.id), passed = was ? context.elapsedS - was.atS : 0;
      let sidewaysMps = was?.sidewaysMps ?? 0, gainMps2 = was?.gainMps2 ?? 0;
      if (was && passed > 1e-4 && passed < .5) sidewaysMps += (clamp((other.laneOffsetM - was.offsetM) / passed, -5, 5) - sidewaysMps) * Math.min(1, passed / .15);
      if (was && passed > 1e-4 && passed < .5) gainMps2 += (clamp((other.speedMps - was.speedMps) / passed, -9, 5) - gainMps2) * Math.min(1, passed / .25);
      this.seen.set(other.id, { offsetM: other.laneOffsetM, atS: context.elapsedS, sidewaysMps, speedMps: other.speedMps, gainMps2 });
      if (gap < -half - 3 && closing > -1) continue;
      movers.push({ other, sidewaysMps: Math.abs(sidewaysMps) < .15 ? 0 : sidewaysMps, gainMps2: Math.abs(gainMps2) < .8 ? 0 : gainMps2 });
    }
    for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
    return movers;
  }

  /**
   * A way through the traffic: the cheapest walk along the road over a grid of offsets, where a cell is closed if some
   * car is there when this car arrives (`squeeze`: with next to no room to spare). Returns the open range round that walk at each point, or the cars in the way.
   */
  private search(movers: readonly Mover[], context: FlatOutContext, def: VehicleDefinition, first: number, n: number, times: Float64Array, low: Float64Array, high: Float64Array, wish: Float64Array, bend: Float64Array, start: Float64Array, speed: number, across: number, old: Plan | null, squeeze = false): { low: Float64Array; high: Float64Array; blocked: Mover[] | null; dodging: boolean; sides: Map<string, -1 | 1> } {
    const D = DRIVE, cellM = squeeze ? D.cellM / 3 : D.cellM, outLow = low.slice(), outHigh = high.slice();
    let last = n - 1; while (last > 4 && times[last]! > D.lookS) last--;
    // Closed ranges at each point.
    const closed: Array<Array<{ from: number; to: number; mover: Mover; side: -1 | 1 | 0; soon: boolean }>> = Array.from({ length: last + 1 }, () => []);
    let any = false;
    for (const mover of movers) {
      const { other, sidewaysMps } = mover, half = (def.lengthM + other.lengthM) / 2 + (squeeze ? 1 : D.endClearM) + (squeeze ? D.endClearS / 3 : D.endClearS) * Math.abs(speed - other.speedMps * other.direction), wide = (def.widthM + other.widthM) / 2 + (squeeze ? .05 : D.sideClearM);
      let nearest = -1, nearestM = Infinity, side: -1 | 1 | 0 = this.sides.get(other.id) ?? 0;
      const own: Array<{ side: -1 | 1 | 0 }> = [];
      const close = (i: number, t: number) => {
        const drift = squeeze ? 0 : clamp(sidewaysMps * Math.min(t, 1.2), -2.5, 2.5), at = other.laneOffsetM + drift, from = Math.min(at, other.laneOffsetM + drift * .5) - wide, to = Math.max(at, other.laneOffsetM + drift * .5) + wide;
        const range = { from, to, mover, side, soon: t < D.settleS }; closed[i]!.push(range); own.push(range);
        // It has moved over since: no room left on the side chosen before.
        if (side && (side > 0 ? to > high[i]! + .2 : from < low[i]! - .2)) { side = 0; for (const each of own) each.side = 0; }
        if (wish[i]! > from && wish[i]! < to) any = true;
      };
      for (let i = 0; i <= last; i++) {
        const t = times[i]!, apart = Math.abs((first + i) * GRID_M - other.progressM - travel(mover, t) * other.direction);
        if (apart < half) { close(i, t); nearest = -2; } else if (nearest !== -2 && apart < nearestM) { nearestM = apart; nearest = i; }
      }
      // An oncoming car can be met between two points.
      if (nearest >= 0 && nearestM < half + GRID_M && nearest < last) close(nearest, times[nearest]!);
    }
    if (!any && !this.offLine(start, wish)) {
      // Nothing in the line's way: keep to it, but stay clear of cars beside it.
      return { low: outLow, high: outHigh, blocked: null, dodging: false, sides: new Map() };
    }
    let least = Infinity, most = -Infinity; for (let i = 0; i <= last; i++) { least = Math.min(least, low[i]!); most = Math.max(most, high[i]!); }
    least = Math.min(least, start[3] ?? 0); most = Math.max(most, start[3] ?? 0);
    const cells = Math.max(2, Math.ceil((most - least) / cellM) + 1), at = (c: number) => least + c * cellM, cost = new Float64Array(cells), next = new Float64Array(cells), from = new Int16Array(cells * (last + 1));
    const from0 = Math.min(3, last), startCell = Math.round((start[from0]! - least) / cellM);
    // Where it can be by then: either side of the straight path it is on, by as much as the tyres can bend it.
    const push = D.acrossShare * across; let middle = start[from0]!, before = start[Math.max(0, from0 - 1)]!;
    cost.fill(Infinity); cost[clamp(startCell, 0, cells - 1)] = 0;
    // Sideways rate it may use: no faster than the tyres can build in one grid step at this speed, and never more
    // than sidewaysMps. At 370 km/h the old ceiling of two cells a step asked for about 10 m/s across the road,
    // which is 6 g: the car ran wide out of its dodge at km 563 and off the road.
    const reach = Math.max(1, Math.ceil(D.sidewaysMps * GRID_M / Math.max(6, speed) / cellM));
    for (let i = from0 + 1; i <= last; i++) {
      const ranges = closed[i]!, lo = low[i]!, hi = high[i]!, was = old && first + i < old.first + old.n && first + i >= old.first ? old.offset[first + i - old.first]! : wish[i]!;
      const later = times[i]! - times[from0]!, spread = push * later * later / 2 + cellM, onward = 2 * middle - before - bend[i - 1]!; before = middle; middle = onward;
      for (let c = 0; c < cells; c++) {
        const o = at(c); let here = .012 * (o - wish[i]!) ** 2 + .01 * (o - was) ** 2;
        if (Math.abs(o - middle) > spread) here += 200 + 60 * (Math.abs(o - middle) - spread);
        if (o < lo - .2) here += 40 * (lo - o) + 20; else if (o > hi + .2) here += 40 * (o - hi) + 20;
        for (const r of ranges) {
          if (o > r.from && o < r.to) here += 400 + 200 * Math.min(o - r.from, r.to - o);
          else { if (r.side && (o <= r.from ? -1 : 1) !== r.side) here += r.soon ? 120 : 2; const gap = o <= r.from ? r.from - o : o - r.to, short = D.sideWishM - D.sideClearM - gap; if (short > 0) here += 1.5 * short * short; if (gap < D.sideTightM - D.sideClearM) here += 3; }
        }
        let best = Infinity, bestFrom = c;
        for (let p = Math.max(0, c - reach); p <= Math.min(cells - 1, c + reach); p++) { const moved = (p - c) * cellM, total = cost[p]! + .5 * moved * moved; if (total < best) { best = total; bestFrom = p; } }
        next[c] = best + here; from[i * cells + c] = bestFrom;
      }
      cost.set(next);
    }
    let c = 0; for (let k = 1; k < cells; k++) if (cost[k]! < cost[c]!) c = k;
    const blocked = new Set<Mover>(), sides = new Map<string, -1 | 1>();
    let dodging = false;
    for (let i = last; i > from0; i--) {
      const o = at(c);
      for (const r of closed[i]!) {
        if (o > r.from + .05 && o < r.to - .05) { blocked.add(r.mover); continue; }
        sides.set(r.mover.other.id, o <= r.from + .05 ? -1 : 1);
        if (o <= r.from + .05) { if (r.from < outHigh[i]!) outHigh[i] = r.from; } else if (r.to > outLow[i]!) outLow[i] = r.to;
      }
      if (closed[i]!.length) {
        // Share spare room between the two sides, up to the gap it would like.
        const room = outHigh[i]! - outLow[i]!, extra = clamp(room * .4, 0, D.sideWishM - D.sideClearM);
        if (outLow[i]! > low[i]!) outLow[i]! += extra; if (outHigh[i]! < high[i]!) outHigh[i]! -= extra;
        if (outLow[i]! > outHigh[i]!) outLow[i] = outHigh[i] = (outLow[i]! + outHigh[i]!) / 2;
        if (wish[i]! < outLow[i]! || wish[i]! > outHigh[i]!) dodging = true;
      }
      c = from[i * cells + c]!;
    }
    for (const { other } of blocked) { const gap = other.progressM - context.progressM - (def.lengthM + other.lengthM) / 2; if (gap > 0) this.nearestGapM = Math.min(this.nearestGapM, gap); }
    return { low: outLow, high: outHigh, blocked: blocked.size ? [...blocked] : null, dodging: dodging || blocked.size > 0, sides };
  }
  private offLine(start: Float64Array, wish: Float64Array): boolean { return Math.abs((start[3] ?? 0) - (wish[3] ?? 0)) > .3; }
}

/** Not moving: broken down, wrecked or in a queue. */
export function standing(other: RouteFollowerObstacle): boolean { return Math.abs(other.speedMps) < .5; }

interface CarLimits { mu: number; brakes: number; aero: number; topSpeed: number; powerPerKg: number }
/** What the car can do now: grip with the weather, tyres, wear and damage, brakes, downforce and top speed. */
function carLimits(state: VehicleState, def: VehicleDefinition, roadGrip: number): CarLimits {
  const limp = limpFactors(state.damage, state.temperatureC, state.wear), wear = (state.wheels.frontLeft.wear + state.wheels.frontRight.wear + state.wheels.rearLeft.wear + state.wheels.rearRight.wear) / 4;
  const compound = compoundGrip(state.tuning.tyreCompound, roadGrip);
  // Weight moving onto the outer wheels costs a few percent of an axle's grip (axleLoadSensitiveGrip).
  return { mu: def.tyreGrip * clamp(roadGrip, .08, 1.4) * compound * (1 - wear * .3) * limp.grip * .97, brakes: limp.brakes, aero: state.tuning.aero * (1 - .65 * state.damage.aero), topSpeed: limp.topSpeed, powerPerKg: def.peakPowerW * state.tuning.power * limp.power / def.massKg };
}

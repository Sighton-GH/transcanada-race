/**
 * The road as watch mode's driver sees it when it drives flat out (G08 Controls, G06 Physics): the smoothest line over
 * everything that is paved, and how much the ground presses on the tyres along it at each speed.
 *
 * - Width: the lanes and the paved shoulders (src/world/carriageway.ts), less half the car and a small margin. A person
 *   can drive there too; nothing about the car or the road is changed.
 * - Line: the path that turns the least inside that width, solved exactly on a fixed 8 m grid (a banded least-squares
 *   problem with bounds), a chunk of road at a time, each chunk carrying on from the one before it.
 * - Load: the car on its springs run over the road's own heights at a set of speeds. Over a crest the tyres carry less
 *   and hold less; through a dip the springs can run out. Both limit the speed there.
 */
import { eastHasExtra } from '../world/lane-survey';
import { crossSection, twoWayLayout, undividedSection } from '../world/carriageway';
import type { WorldRoute } from '../world/route';
import { tunnelSpans } from '../world/tunnel-lining';
import { GRAVITY, getVehicleDefinition } from '../vehicles';
import type { VehicleDefinition } from '../vehicles';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/** Grid spacing along the road, metres. */
export const GRID_M = 8;
/** Speeds (m/s) at which the load on the tyres is worked out. */
export const LOAD_SPEEDS = [30, 45, 60, 75, 90, 105, 120, 135, 150] as const;

export const ROAD_USE = {
  /** Clear distance from the car's side to the paved edge on a divided road: median barrier side, outside. */
  medianMarginM: .45, outsideMarginM: .5,
  /** The same on a two-way road (a strip of gravel lies beyond the pavement there). */
  twoWayMarginM: .3,
  /** Between the car's side and the paint of its own side of a two-way road. */
  lineMarginM: .15,
  /** Extra room beside tunnel walls and portals, from this far before them. */
  tunnelMarginM: .7, tunnelLeadM: 60,
  /** The usable width narrows and widens no faster than this (metres per metre of road). */
  taper: .035,
  /** Margin on a road without shoulders. */
  bareMarginM: .4,
  /**
   * Pull towards its lane (the second one of a divided road, for a car that passes everyone), relative to bending. Strong
   * enough that it leaves the lane only for a bend that asks for more road: at 2e-7 it rode on the edge lines for half of the way.
   */
  centring: 4e-5,
  /** Over a crest the tyres may carry less than this share of the car's weight for no longer than crestS seconds. */
  crestLoad: .12, crestS: .012,
  /** The same with the autopilot's extra downforce, which has the wheels down again within a few metres. */
  helpedCrestS: .12,
  /** Least room kept between the car's floor and the road through a dip or on landing, after leaning in a bend. */
  floorClearM: .045,
} as const;

/**
 * Least-squares offsets: minimises the sum of (bend[i] + o[i-1] - 2 o[i] + o[i+1])^2 + pull[i] (o[i] - target[i])^2 with
 * low <= o <= high. Bounds are held by re-solving with a stiff spring on every offset that lies beyond its bound.
 * The first `fixed` offsets are kept as given in `out`. Pentadiagonal, so the cost grows only with the length.
 */
export function smoothOffsets(n: number, bend: Float64Array, low: Float64Array, high: Float64Array, target: Float64Array, pull: Float64Array, out: Float64Array, fixed = 0, passes = 24): void {
  const wall = 4, side = new Int8Array(n), d0 = new Float64Array(n), d1 = new Float64Array(n), d2 = new Float64Array(n), rhs = new Float64Array(n), start = Float64Array.from(out.subarray(0, fixed));
  for (let pass = 0; pass < passes; pass++) {
    d0.fill(0); d1.fill(0); d2.fill(0); rhs.fill(0);
    for (let i = 1; i < n - 1; i++) {
      const b = bend[i]!;
      d0[i - 1]! += 1; d0[i]! += 4; d0[i + 1]! += 1; d1[i - 1]! -= 2; d1[i]! -= 2; d2[i - 1]! += 1;
      rhs[i - 1]! -= b; rhs[i]! += 2 * b; rhs[i + 1]! -= b;
    }
    for (let i = 0; i < n; i++) {
      let w = pull[i]!, t = w * target[i]!;
      if (side[i]! < 0) { w += wall; t += wall * low[i]!; } else if (side[i]! > 0) { w += wall; t += wall * high[i]!; }
      if (i < fixed) { w += 1e7; t += 1e7 * start[i]!; }
      d0[i]! += w; rhs[i]! += t;
    }
    // LDL' factorisation in place, then the two triangular solves.
    for (let i = 0; i < n; i++) {
      const p = d0[i]!, a = d1[i]! / p, b = d2[i]! / p;
      if (i + 1 < n) { d0[i + 1]! -= a * d1[i]!; if (i + 2 < n) d1[i + 1]! -= a * d2[i]!; rhs[i + 1]! -= a * rhs[i]!; }
      if (i + 2 < n) { d0[i + 2]! -= b * d2[i]!; rhs[i + 2]! -= b * rhs[i]!; }
      d1[i] = a; d2[i] = b;
    }
    let changed = false;
    for (let i = n - 1; i >= 0; i--) {
      out[i] = rhs[i]! / d0[i]! - (i + 1 < n ? d1[i]! * out[i + 1]! : 0) - (i + 2 < n ? d2[i]! * out[i + 2]! : 0);
      const next = i < fixed ? 0 : out[i]! < low[i]! ? -1 : out[i]! > high[i]! ? 1 : 0;
      if (next !== side[i]) { side[i] = next; changed = true; }
    }
    if (!changed) break;
  }
  for (let i = fixed; i < n; i++) out[i] = clamp(out[i]!, Math.min(low[i]!, high[i]!) - .05, Math.max(low[i]!, high[i]!) + .05);
}

interface Chunk {
  /** Centre points, unit normals to the right, usable range, line offset, curvature of the centre line. */
  x: Float64Array; z: Float64Array; nx: Float64Array; nz: Float64Array; low: Float64Array; high: Float64Array; offset: Float64Array; bend: Float64Array; grade: Float64Array;
  /** For each grid point at each of LOAD_SPEEDS: load over standing load, and the least room under the car's floor (m). */
  load: Float32Array; room: Float32Array;
  /** The speed at which the car starts to leave the road here. */
  crestMps: Float64Array;
}
const CHUNK = 192, AHEAD = 90, BEHIND = 40;
/** The lane beside the slow one, and on a divided stretch with one lane each way that one. */
const secondLane = (centresM: readonly number[]): number => centresM[1] ?? centresM[0]!;

export class FlatOutLine {
  private readonly chunks = new Map<number, Chunk>();
  private pending: { c: number; stages: Generator<undefined, Chunk> } | null = null;
  private frame: unknown;
  private readonly tunnels: ReadonlyArray<readonly [number, number]>;
  /** Grid points on the route. */
  readonly count: number;
  constructor(readonly route: WorldRoute, readonly def: VehicleDefinition) {
    this.frame = route.frame; this.count = Math.floor(route.length / GRID_M) + 1; this.tunnels = tunnelSpans(route);
  }
  /** Chunks held (for tests). */
  get solvedChunks(): number { return this.chunks.size; }

  /** Paved range for the car's centre at a chainage (positive right). */
  usable(chainageM: number): [number, number] {
    const s = clamp(chainageM, 0, this.route.length), width = this.route.sample(s).width, half = this.def.widthM / 2, two = this.route.undividedAt(s);
    // Only the joined race route is streamed with paved shoulders; a lone section's road mesh ends at its edge.
    if (!this.route.sections.length) { const room = Math.max(0, width / 2 - half - ROAD_USE.bareMarginM); return [-room, room]; }
    const section = two ? undividedSection(width) : crossSection(width);
    let left = section.pavedLeftM + half + (two ? ROAD_USE.twoWayMarginM : ROAD_USE.medianMarginM), right = section.pavedRightM - half - (two ? ROAD_USE.twoWayMarginM : ROAD_USE.outsideMarginM);
    // The five-lane bridge's barrier stands on the paved edge.
    if (!two && section.lanes >= 5) left = Math.max(left, -width / 2 + half + ROAD_USE.medianMarginM);
    for (const [a, b] of this.tunnels) if (s > a - ROAD_USE.tunnelLeadM && s < b + ROAD_USE.tunnelLeadM) { left = Math.max(left, section.pavedLeftM + half + ROAD_USE.tunnelMarginM); right = Math.min(right, section.pavedRightM - half - ROAD_USE.tunnelMarginM - (two ? 0 : .6)); }
    return left < right ? [left, right] : [(left + right) / 2, (left + right) / 2];
  }

  /** Where the line itself may go: on a two-way road between the centre line and the edge line. The rest of the pavement is for going round others. */
  private preferred(chainageM: number, [left, right]: readonly [number, number]): [number, number] {
    const s = clamp(chainageM, 0, this.route.length); if (!this.route.sections.length || !this.route.undividedAt(s)) return [left, right];
    const lanes = twoWayLayout(this.route.sample(s).width, eastHasExtra(this.route, s)), half = this.def.widthM / 2 + ROAD_USE.lineMarginM, from = Math.max(left, lanes.centreLineM + half), to = Math.min(right, lanes.rightEdgeM - half);
    return from < to ? [from, to] : [(from + to) / 2, (from + to) / 2];
  }

  /** The chunk holding grid point i, and i's index in it. */
  at(i: number): { chunk: Chunk; k: number } {
    if (this.frame !== this.route.frame) { this.chunks.clear(); this.pending = null; this.frame = this.route.frame; }
    const index = clamp(i, 0, this.count - 1), c = Math.floor(index / CHUNK);
    let chunk = this.chunks.get(c);
    if (!chunk) {
      const stages = this.pending?.c === c ? this.pending.stages : this.build(c); this.pending = null;
      let done = stages.next(); while (!done.done) done = stages.next();
      chunk = done.value; this.keep(c, chunk);
    }
    return { chunk, k: index - c * CHUNK };
  }
  private keep(c: number, chunk: Chunk): void {
    this.chunks.set(c, chunk);
    for (const key of this.chunks.keys()) if (Math.abs(key - c) > 2) this.chunks.delete(key);
  }
  /** Work ahead, a little on each call (about a millisecond), so that reaching the next stretch never holds up a frame. */
  prepare(i: number): void {
    const c = Math.floor(clamp(i, 0, this.count - 1) / CHUNK);
    if (this.frame !== this.route.frame || this.chunks.has(c) || c > 0 && !this.chunks.has(c - 1)) return;
    if (this.pending?.c !== c) this.pending = { c, stages: this.build(c) };
    const step = this.pending.stages.next();
    if (step.done) { this.pending = null; this.keep(c, step.value); }
  }
  /** Line offset at a chainage. */
  offsetAt(chainageM: number): number {
    const f = clamp(chainageM / GRID_M, 0, this.count - 1), i = Math.min(this.count - 2, Math.floor(f)), t = f - i, a = this.at(i), b = this.at(i + 1);
    return a.chunk.offset[a.k]! * (1 - t) + b.chunk.offset[b.k]! * t;
  }

  private *build(c: number): Generator<undefined, Chunk> {
    const from = c * CHUNK, before = this.chunks.get(c - 1), lead = before ? 4 : Math.min(from, BEHIND), first = from - lead, n = Math.max(6, Math.min(this.count, from + CHUNK + AHEAD) - first);
    const make = () => new Float64Array(n), x = make(), z = make(), nx = make(), nz = make(), low = make(), high = make(), offset = make(), bend = make(), target = make(), pull = make(), grade = make(), least = make(), most = make(), wish = make();
    for (let i = 0; i < n; i++) {
      if (i % 80 === 79) yield;
      const s = Math.min(this.route.length, (first + i) * GRID_M), p = this.route.sample(s), range = this.usable(s), own = this.preferred(s, range);
      x[i] = p.x; z[i] = p.z; grade[i] = p.grade; low[i] = range[0]; high[i] = range[1]; least[i] = own[0]; most[i] = own[1]; wish[i] = this.route.sections.length && !this.route.undividedAt(s) ? secondLane(crossSection(p.width).laneCentresM) : (own[0] + own[1]) / 2;
    }
    // Narrow early and widen late, so the line never meets a sudden step in the width.
    const step = ROAD_USE.taper * GRID_M;
    for (const [l, h] of [[low, high], [least, most]] as const) {
      for (let i = 1; i < n; i++) { l[i] = Math.max(l[i]!, l[i - 1]! - step); h[i] = Math.min(h[i]!, h[i - 1]! + step); }
      for (let i = n - 2; i >= 0; i--) { l[i] = Math.max(l[i]!, l[i + 1]! - step); h[i] = Math.min(h[i]!, h[i + 1]! + step); }
      for (let i = 0; i < n; i++) if (l[i]! > h[i]!) l[i] = h[i] = (l[i]! + h[i]!) / 2;
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = x[b]! - x[a]!, dz = z[b]! - z[a]!, l = Math.hypot(dx, dz) || 1;
      nx[i] = dz / l; nz[i] = -dx / l; target[i] = clamp(wish[i]!, least[i]!, most[i]!); pull[i] = ROAD_USE.centring;
      if (i > 0 && i < n - 1) bend[i] = (x[a]! - 2 * x[i]! + x[b]!) * nx[i]! + (z[a]! - 2 * z[i]! + z[b]!) * nz[i]!;
    }
    yield;
    if (before) for (let i = 0; i < lead; i++) offset[i] = before.offset[CHUNK - lead + i]!;
    smoothOffsets(n, bend, least, most, target, pull, offset, before ? lead : 0);
    const core = (a: Float64Array) => a.slice(lead, lead + CHUNK), count = Math.min(CHUNK, n - lead);
    yield;
    const { load, room, crestMps } = yield* this.loads(from, count);
    return { x: core(x), z: core(z), nx: core(nx), nz: core(nz), low: core(low), high: core(high), offset: core(offset), bend: core(bend), grade: core(grade), load, room, crestMps };
  }

  /** Runs the car, on its front and rear springs, over the road's heights at each of LOAD_SPEEDS. */
  private *loads(from: number, count: number): Generator<undefined, { load: Float32Array; room: Float32Array; crestMps: Float64Array }> {
    const L = LOAD_SPEEDS.length, load = new Float32Array(CHUNK * L).fill(1), room = new Float32Array(CHUNK * L).fill(1), crestMps = new Float64Array(CHUNK).fill(Infinity);
    const def = this.def, settle = 120, startM = from * GRID_M - settle, metres = settle + count * GRID_M + 4, pad = 4;
    const ys = new Float64Array(metres + 2 * pad + 2);
    for (let i = 0; i < ys.length; i++) { if (i % 250 === 249) yield; ys[i] = this.route.sample(clamp(startM + i - pad, 0, this.route.length)).y; }
    const height = (m: number) => { const f = m + pad, i = Math.floor(f); return ys[i]! + (ys[i + 1]! - ys[i]!) * (f - i); };
    const a = def.wheelbaseM * (1 - def.frontWeightFraction), b = def.wheelbaseM - a, k = 2 * def.springRateNPerM, c = 2 * def.dampingNsPerM, m = def.massKg, weight = m * GRAVITY, travel = def.suspensionTravelM, most = 2 * weight * (def.wheelLoadLimit ?? 1.5);
    const stillFront = weight * def.frontWeightFraction / k, stillRear = weight * (1 - def.frontWeightFraction) / k, inertia = m * (def.lengthM ** 2 + def.heightM ** 2) / 12, end = def.lengthM * .46, floor = def.heightM * .2;
    const hopS = def === getVehicleDefinition(def.id) ? ROAD_USE.crestS : ROAD_USE.helpedCrestS;
    for (let l = 0; l < L; l++) {
      const v = LOAD_SPEEDS[l]!, down = .5 * 1.225 * def.downforceAreaM2 * v * v, steps = Math.max(1, Math.round(100 / v)), dt = 1 / v / steps;
      // Under full power the push at the road presses the tail down.
      const squat = Math.min(def.peakPowerW * .95 / v, m * 8) * def.cogHeightM;
      let front = height(a), rear = height(-b), z = (front * b + rear * a) / def.wheelbaseM - down / (2 * k), tilt = (front - rear) / def.wheelbaseM, up = 0, turn = 0, light = 0;
      { const next = height(1 + a), last = height(1 - b); up = ((next * b + last * a) / def.wheelbaseM - (front * b + rear * a) / def.wheelbaseM) * v; }
      for (let s = 0; s < metres - 1; s++) {
        if (s % 400 === 399) yield;
        let carried = 0;
        for (let j = 1; j <= steps; j++) {
          const at = s + j / steps, nextFront = height(at + a), nextRear = height(at - b);
          z += up * dt; tilt += turn * dt;
          const squeezeFront = stillFront + nextFront - z - a * tilt, squeezeRear = stillRear + nextRear - z + b * tilt;
          const pushFront = squeezeFront > 0 ? Math.min(most, Math.max(0, k * Math.min(squeezeFront, travel) + c * ((nextFront - front) / dt - up - a * turn))) : 0, pushRear = squeezeRear > 0 ? Math.min(most, Math.max(0, k * Math.min(squeezeRear, travel) + c * ((nextRear - rear) / dt - up + b * turn))) : 0;
          up += ((pushFront + pushRear - down) / m - GRAVITY) * dt; turn += (a * pushFront - b * pushRear + squat) / inertia * dt; front = nextFront; rear = nextRear;
          carried += (pushFront + pushRear) / steps;
        }
        light = carried < (weight + down) * ROAD_USE.crestLoad ? light + 1 / v : 0;
        const cell = Math.floor((s - settle) / GRID_M); if (s < settle || cell >= count) continue;
        const index = cell * L + l, share = (carried - down) / weight;
        load[index] = (s - settle) % GRID_M === 0 ? share / GRID_M : load[index]! + share / GRID_M;
        // Room under the nose and the tail: a floor that touches the road at speed digs in and stops the car dead.
        const nose = floor + z + end * tilt - height(s + 1 + end), tail = floor + z - end * tilt - height(s + 1 - end);
        room[index] = Math.min(room[index]!, nose, tail);
        if (light > hopS) crestMps[cell] = Math.min(crestMps[cell]!, l > 0 ? (LOAD_SPEEDS[l - 1]! + v) / 2 : 24);
      }
    }
    return { load, room, crestMps };
  }
}

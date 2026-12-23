/**
 * Continuous curves for a densified centreline.
 *
 * Route packages carry a station every 10-12 m along a chain of source chords. Rounding the
 * chord corners inside 1.5 m (centreline-smoothing.ts) leaves bends of 20-45 degrees packed
 * into one or two stations, and a 12 m station spacing draws every other bend as a polygon.
 * Pavement, shoulder, paint, colliders and steering all read this one line, so it is fixed here:
 *
 * 1. Every corner of the polyline is spread along the road. A polyline is a straight line plus
 *    one ramp per corner, `turn_i * max(0, s - s_i)`; replacing each ramp by the same ramp
 *    convolved with a smooth kernel gives a curve with continuous curvature that eases in and
 *    out like a transition spiral, exactly, with no fitting. The kernel is 2G - G*G (G a
 *    Gaussian of `sigmaM`), which keeps the middle of a long bend on the source line instead of
 *    pulling it inwards.
 * 2. The kernel narrows where the curve would leave the source line by more than
 *    `maxShiftM` (`hardShiftM` at the few corners that would otherwise stay tighter than a car can drive).
 * 3. The small change in length is spread along the road, so chainage, tile seams, checkpoints
 *    and saves keep their stations, and pinned stations do not move at all.
 * 4. Grade breaks are eased the same way over `gradeSigmaM`, by at most `maxLiftM`.
 * 5. Stations are added only where the road bends: no more than `maxTurnDeg` of heading and
 *    `maxGradeStep` of grade per row (and every `startStepM` over `denseStartM`, where a section
 *    of the joined race road is bent onto the one before it).
 */
import { LocalFrame, type Geodetic } from './geodesy';
import type { SmoothablePoint } from './centreline-smoothing';

export interface CentrelineEasing {
  /** Kernel width: a corner is spread over about four times this. */
  sigmaM: number;
  /** Narrowest kernel used only to respect `maxShiftM`. */
  minSigmaM: number;
  /** Furthest the line may leave the line it was given, sideways, in ordinary bends. */
  maxShiftM: number;
  /** ... and at corners so sharp that `maxShiftM` would leave them undrivably tight. */
  hardShiftM: number;
  /** Most heading change between two neighbouring stations. */
  maxTurnDeg: number;
  /** The line returns to a pinned station over this length. */
  pinEaseM: number;
  /** Length change is spread over about this far either side. */
  spreadM: number;
  /** Kernel width for grade breaks, the most it may move the road up or down, and the grade change per row. */
  gradeSigmaM: number; maxLiftM: number; maxGradeStep: number;
  denseStartM: number; startStepM: number;
  pinned?: (point: SmoothablePoint, index: number) => boolean;
}
export const DEFAULT_CENTRELINE_EASING: CentrelineEasing = { sigmaM: 26, minSigmaM: 17, maxShiftM: 3, hardShiftM: 5, maxTurnDeg: 1.5, pinEaseM: 36, spreadM: 90, gradeSigmaM: 11, maxLiftM: .4, maxGradeStep: .015, denseStartM: 0, startStepM: 2.5 };
/** Chainage may differ from the measured distance between two eased stations by this share. */
export const EASED_SCALE_TOLERANCE = .02;

export interface EasingReport { stations: number; added: number; corners: number; maxShiftM: number; maxLiftM: number; maxScaleError: number; minRadiusM: number; minRadiusChainage: number }

// ---- The kernel ------------------------------------------------------------
// psi(x): what smoothing adds to max(0, x), for unit sigma. Even, and zero beyond REACH.
/** Spacing of the working grid along the road. */
const GRID_M = 4;
const REACH = 5, TABLE = 2048, psi = new Float64Array(TABLE + 2), gaussian = new Float64Array(TABLE + 2);
{
  const pdf = (x: number) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  // Upper tail of the normal distribution (Abramowitz and Stegun 26.2.17, error below 1e-7).
  const tail = (x: number) => { const t = 1 / (1 + .2316419 * x); return pdf(x) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); };
  const ramp = (x: number) => pdf(x) - x * tail(x);
  for (let i = 0; i <= TABLE; i++) { const x = i * REACH / TABLE; psi[i] = 2 * ramp(x) - Math.SQRT2 * ramp(x / Math.SQRT2); }
  for (let i = 0; i < TABLE; i++) gaussian[i] = ramp(i * REACH / TABLE);
  const end = psi[TABLE]!;
  for (let i = 0; i <= TABLE; i++) psi[i] = psi[i]! - end * (i / TABLE) ** 4;
}
const kernel = (x: number) => { const u = Math.abs(x) * (TABLE / REACH); if (u >= TABLE) return 0; const i = u | 0; return psi[i]! + (psi[i + 1]! - psi[i]!) * (u - i); };

const gaussianRamp = (x: number) => { const u = Math.abs(x) * (TABLE / REACH); if (u >= TABLE) return 0; const i = u | 0; return gaussian[i]! + (gaussian[i + 1]! - gaussian[i]!) * (u - i); };

const wrap = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
const smoothstep = (u: number) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };

/** Three box filters (nearly a Gaussian of sigma `halfWidth` cells) that hold both ends exactly. */
function spreadEvenly(values: Float64Array, halfWidth: number): Float64Array {
  const n = values.length, h = Math.min(halfWidth, Math.max(0, n - 1));
  if (n < 3 || h < 1) return values;
  let current = values;
  for (let pass = 0; pass < 3; pass++) {
    // Odd reflection about each end value.
    const at = (i: number) => i < 0 ? 2 * current[0]! - current[-i]! : i >= n ? 2 * current[n - 1]! - current[2 * (n - 1) - i]! : current[i]!;
    const next = new Float64Array(n);
    let sum = 0;
    for (let k = -h; k <= h; k++) sum += at(k);
    for (let i = 0; i < n; i++) { next[i] = sum / (2 * h + 1); sum += at(i + h + 1) - at(i - h); }
    current = next;
  }
  return current;
}

/**
 * Returns the eased, adaptively dense centreline. The given stations all remain, at the same
 * chainage, with their own source id, width and structure; extra ones sit between them.
 */
export function easeCentreline<T extends SmoothablePoint>(points: readonly T[], origin: Geodetic, options: Partial<CentrelineEasing> = {}): { points: T[]; report: EasingReport } {
  const o = { ...DEFAULT_CENTRELINE_EASING, ...options }, n = points.length;
  const report: EasingReport = { stations: n, added: 0, corners: 0, maxShiftM: 0, maxLiftM: 0, maxScaleError: 0, minRadiusM: Infinity, minRadiusChainage: 0 };
  if (n < 3) return { points: [...points], report };
  const frame = new LocalFrame(origin), local = points.map(p => frame.toLocal(p));
  const S = new Float64Array(n);
  for (let i = 1; i < n; i++) S[i] = S[i - 1]! + Math.hypot(local[i]!.x - local[i - 1]!.x, local[i]!.z - local[i - 1]!.z);
  const pins = points.flatMap((p, i) => i === 0 || i === n - 1 || o.pinned?.(p, i) ? [i] : []);
  const pinS = pins.map(i => S[i]!);
  // Distance to the nearest pinned station, for increasing s.
  let pinCursor = 0;
  const pinDistance = (s: number) => {
    while (pinCursor > 0 && pinS[pinCursor]! > s) pinCursor--;
    while (pinCursor + 2 < pinS.length && pinS[pinCursor + 1]! <= s) pinCursor++;
    return Math.min(Math.abs(s - pinS[pinCursor]!), Math.abs(pinS[pinCursor + 1]! - s));
  };

  // Corners: where, and the change of unit tangent.
  const cs: number[] = [], tx: number[] = [], tz: number[] = [], sigma: number[] = [];
  for (let i = 1; i + 1 < n; i++) {
    const a = local[i - 1]!, b = local[i]!, c = local[i + 1]!, l0 = S[i]! - S[i - 1]!, l1 = S[i + 1]! - S[i]!;
    const dx = (c.x - b.x) / l1 - (b.x - a.x) / l0, dz = (c.z - b.z) / l1 - (b.z - a.z) / l0;
    if (Math.hypot(dx, dz) < 1e-5) continue;
    cs.push(S[i]!); tx.push(dx); tz.push(dz);
    // Near a pinned station the kernel must fit between it and the corner.
    sigma.push(Math.min(o.sigmaM, Math.max(3, pinDistance(S[i]!) / 1.9)));
  }
  report.corners = cs.length;
  const reach = REACH * o.sigmaM;
  let first = 0;
  /** Sideways move of the line at s (call with increasing s; `first` slides along). */
  const move = (s: number, out: [number, number]) => {
    while (first > 0 && cs[first - 1]! >= s - reach) first--;
    while (first < cs.length && cs[first]! < s - reach) first++;
    let x = 0, z = 0;
    for (let i = first; i < cs.length && cs[i]! <= s + reach; i++) {
      const w = sigma[i]!, k = kernel((s - cs[i]!) / w);
      if (k !== 0) { x += tx[i]! * k * w; z += tz[i]! * k * w; }
    }
    const hold = smoothstep(pinDistance(s) / o.pinEaseM);
    out[0] = x * hold; out[1] = z * hold;
  };

  // Even grid along the source line, with the pinned stations on it.
  const pinAt: number[] = [0], spans = pinS.slice(1).map((b, k) => Math.max(1, Math.round((b - pinS[k]!) / GRID_M)));
  for (const steps of spans) pinAt.push(pinAt.at(-1)! + steps);
  const grid = new Float64Array(pinAt.at(-1)! + 1);
  spans.forEach((steps, k) => { for (let j = 0; j <= steps; j++) grid[pinAt[k]! + j] = pinS[k]! + (pinS[k + 1]! - pinS[k]!) * j / steps; });
  const m = grid.length, mx = new Float64Array(m), mz = new Float64Array(m), out: [number, number] = [0, 0];
  for (let k = 0; k < m; k++) { move(grid[k]!, out); mx[k] = out[0]; mz[k] = out[1]; }

  // Narrow the kernels that carry the line too far, then redo just those stretches.
  for (let round = 0; round < 14; round++) {
    const factor = new Map<number, number>();
    let c = 0;
    for (let k = 0; k < m; k++) {
      const shift = Math.hypot(mx[k]!, mz[k]!);
      if (shift <= o.maxShiftM) continue;
      const s = grid[k]!, near = 2 * o.sigmaM;
      while (c < cs.length && cs[c]! < s - near) c++;
      for (let i = c; i < cs.length && cs[i]! <= s + near; i++) {
        const limit = shift > o.hardShiftM ? o.hardShiftM : sigma[i]! > o.minSigmaM ? o.maxShiftM : Infinity;
        const f = Math.max(.7, limit / shift * .98);
        if (f < 1 && f < (factor.get(i) ?? 1)) factor.set(i, f);
      }
    }
    if (!factor.size) break;
    for (const [i, f] of factor) {
      const at = Math.max(0, Math.min(m - 1, Math.round(cs[i]! / S[n - 1]! * (m - 1))));
      const over = Math.hypot(mx[at]!, mz[at]!) > o.hardShiftM;
      sigma[i] = Math.max(over ? 3 : Math.min(sigma[i]!, o.minSigmaM), sigma[i]! * f);
    }
    const touched = [...factor.keys()].sort((a, b) => a - b);
    // Recompute merged ranges.
    let start = -1, end = -1;
    const redo = (from: number, to: number) => {
      let j = lower(grid, from);
      for (; j < m && grid[j]! <= to; j++) { move(grid[j]!, out); mx[j] = out[0]; mz[j] = out[1]; }
    };
    for (const i of touched) {
      const from = cs[i]! - reach, to = cs[i]! + reach;
      if (start < 0 && end < 0) { start = from; end = to; } else if (from <= end) end = to; else { redo(start, end); start = from; end = to; }
    }
    redo(start, end);
  }

  // Grade breaks, one per station, eased by a plain Gaussian (its ramp is never negative).
  const breaks = new Float64Array(n);
  for (let i = 1; i + 1 < n; i++) breaks[i] = (points[i + 1]!.height - points[i]!.height) / (S[i + 1]! - S[i]!) - (points[i]!.height - points[i - 1]!.height) / (S[i]! - S[i - 1]!);
  const liftReach = 4 * o.gradeSigmaM;
  let low = 1;
  const lift = (s: number) => {
    while (low > 1 && S[low - 1]! >= s - liftReach) low--;
    while (low < n && S[low]! < s - liftReach) low++;
    let sum = 0;
    for (let i = low; i + 1 < n && S[i]! <= s + liftReach; i++) sum += breaks[i]! * gaussianRamp((s - S[i]!) / o.gradeSigmaM);
    const limited = o.maxLiftM * Math.tanh(sum * o.gradeSigmaM / o.maxLiftM) * smoothstep(pinDistance(s) / o.pinEaseM);
    report.maxLiftM = Math.max(report.maxLiftM, Math.abs(limited));
    return limited;
  };

  // The curve on the grid and its length.
  const cx = new Float64Array(m), cz = new Float64Array(m), length = new Float64Array(m), excess = new Float64Array(m), rise = new Float64Array(m);
  let leg = 0;
  const source = (s: number) => { while (leg > 0 && S[leg]! > s) leg--; while (leg + 2 < n && S[leg + 1]! <= s) leg++; return (s - S[leg]!) / (S[leg + 1]! - S[leg]!); };
  for (let k = 0; k < m; k++) {
    const t = source(grid[k]!), a = local[leg]!, b = local[leg + 1]!;
    cx[k] = a.x + (b.x - a.x) * t + mx[k]!; cz[k] = a.z + (b.z - a.z) * t + mz[k]!;
    rise[k] = points[leg]!.height + (points[leg + 1]!.height - points[leg]!.height) * t + lift(grid[k]!);
    if (k) length[k] = length[k - 1]! + Math.hypot(cx[k]! - cx[k - 1]!, cz[k]! - cz[k - 1]!);
    excess[k] = length[k]! - grid[k]!;
    report.maxShiftM = Math.max(report.maxShiftM, Math.hypot(mx[k]!, mz[k]!));
  }
  // Give each station the point whose curve length is its own plus an even share of the change.
  const target = new Float64Array(m), step = S[n - 1]! / (m - 1);
  for (let p = 1; p < pinAt.length; p++) {
    const a = pinAt[p - 1]!, b = pinAt[p]!, share = spreadEvenly(excess.slice(a, b + 1), Math.round(o.spreadM / step));
    for (let k = a; k <= b; k++) target[k] = grid[k]! + share[k - a]!;
  }
  // Heading along the grid (centred), for the station density.
  const heading = new Float64Array(m);
  for (let k = 0; k < m; k++) { const a = Math.max(0, k - 1), b = Math.min(m - 1, k + 1); heading[k] = Math.atan2(cx[b]! - cx[a]!, cz[b]! - cz[a]!); }
  for (let k = 2; k + 2 < m; k++) {
    const turn = Math.abs(wrap(heading[k + 1]! - heading[k - 1]!)), radius = (length[k + 1]! - length[k - 1]!) / Math.max(1e-9, turn);
    if (radius < report.minRadiusM) { report.minRadiusM = radius; report.minRadiusChainage = points[0]!.chainage + grid[k]!; }
  }

  // Source position along the road (s) of the station that was at `s0`.
  let gi = 0, ai = 0;
  const place = (s0: number) => {
    while (gi > 0 && grid[gi]! > s0) gi--;
    while (gi + 2 < m && grid[gi + 1]! <= s0) gi++;
    const want = target[gi]! + (target[gi + 1]! - target[gi]!) * (s0 - grid[gi]!) / (grid[gi + 1]! - grid[gi]!);
    while (ai > 0 && length[ai]! > want) ai--;
    while (ai + 2 < m && length[ai + 1]! <= want) ai++;
    return Math.max(0, Math.min(S[n - 1]!, grid[ai]! + (grid[ai + 1]! - grid[ai]!) * (want - length[ai]!) / (length[ai + 1]! - length[ai]!)));
  };
  const headingAt = (s: number) => { let k = Math.max(0, Math.min(m - 2, Math.floor(s / step))); while (k > 0 && grid[k]! > s) k--; while (k + 2 < m && grid[k + 1]! <= s) k++; const t = (s - grid[k]!) / (grid[k + 1]! - grid[k]!); return heading[k]! + wrap(heading[k + 1]! - heading[k]!) * t; };
  const gradeAt = (s: number) => { const k = Math.max(1, Math.min(m - 2, Math.round(s / step))); return (rise[k + 1]! - rise[k - 1]!) / (grid[k + 1]! - grid[k - 1]!); };
  /** `base` moved to the curve at source position s. */
  const placedPoint = (base: T, s: number, chainage: number): T => {
    const t = source(s), a = leg, p = local[a]!, q = local[a + 1]!;
    move(s, out);
    const up = lift(s), at = { x: p.x + (q.x - p.x) * t + out[0], y: p.y + (q.y - p.y) * t + up, z: p.z + (q.z - p.z) * t + out[1] };
    measure(at.x, at.y, at.z, chainage);
    const g = frame.toGlobal(at), point = { ...base };
    point.lat = g.lat; point.lon = g.lon; point.chainage = chainage;
    point.height = points[a]!.height + (points[a + 1]!.height - points[a]!.height) * t + up;
    return point;
  };
  const placed = new Float64Array(n), isPin = new Set(pins);
  for (let i = 0; i < n; i++) placed[i] = isPin.has(i) ? S[i]! : place(S[i]!);
  const result: T[] = [], maxTurn = o.maxTurnDeg * Math.PI / 180;
  // Measured distance against chainage, from the local coordinates (curvature of the earth is nothing here).
  let bx = local[0]!.x, by = local[0]!.y, bz = local[0]!.z, bs = points[0]!.chainage;
  const measure = (x: number, y: number, z: number, chainage: number) => {
    const was = Math.hypot(x - bx, y - by, z - bz);
    report.maxScaleError = Math.max(report.maxScaleError, Math.abs(chainage - bs - was) / was);
    bx = x; by = y; bz = z; bs = chainage;
  };
  for (let i = 0; i < n; i++) {
    const p = points[i]!, s = placed[i]!;
    if (isPin.has(i)) { result.push({ ...p }); if (i) measure(local[i]!.x, local[i]!.y, local[i]!.z, p.chainage); } else result.push(placedPoint(p, s, p.chainage));
    if (i + 1 === n) break;
    const q = points[i + 1]!, end = placed[i + 1]!;
    // Turning inside the interval, sampled at its middle too: a corner can lie inside it.
    const h0 = headingAt(s), h1 = headingAt((s + end) / 2), h2 = headingAt(end);
    const g0 = gradeAt(s), g1 = gradeAt((s + end) / 2), g2 = gradeAt(end);
    const legs = Math.max(1, Math.ceil(2 * Math.max(Math.abs(wrap(h1 - h0)), Math.abs(wrap(h2 - h1))) / maxTurn), Math.ceil((Math.abs(g1 - g0) + Math.abs(g2 - g1)) / o.maxGradeStep),
      S[i]! < o.denseStartM ? Math.ceil((end - s) / o.startStepM) : 1);
    // A tunnel ends at its last station: rows added beyond it are open road.
    const structure = p.structure === 'tunnel' && q.structure !== 'tunnel' ? 'road' : p.structure;
    for (let j = 1; j < legs; j++) {
      const t = j / legs, at = place(S[i]! + (S[i + 1]! - S[i]!) * t);
      const point = placedPoint(p, at, p.chainage + (q.chainage - p.chainage) * t);
      point.width = p.width + (q.width - p.width) * t;
      if (structure !== undefined) point.structure = structure;
      result.push(point);
      report.added++;
    }
  }
  report.stations = result.length;
  return { points: result, report };
}

/** First index whose value is at least `value`. */
function lower(sorted: Float64Array, value: number): number {
  let a = 0, b = sorted.length;
  while (a < b) { const mid = (a + b) >> 1; if (sorted[mid]! < value) a = mid + 1; else b = mid; }
  return a;
}

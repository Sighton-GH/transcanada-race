import { LocalFrame, type Geodetic } from './geodesy';

/**
 * Corridor smoothing for route packages whose centreline is a densified source
 * polyline. NRN carriageway lines keep a vertex every 30–80 m, so each curve is a
 * chain of straight chords with 5–15° corners; the road, markings, AI and steering
 * all inherit those corners. Highways are built as continuous curves, so this fits a
 * circular arc into every source corner, tangent to both chords:
 *
 * - each arc is as wide as the neighbouring chords allow (tangent points no further
 *   than halfway along each chord), but its apex never moves more than `maxShiftM`
 *   from the source vertex;
 * - points only move sideways (perpendicular to their chord), so source stations,
 *   chainage and tile seams stay where they are; a final pass keeps every segment
 *   within the route validator's 0.5% chainage-to-distance tolerance;
 * - pinned points (the ends, scoring knots and by default structures whose geometry
 *   is fixed elsewhere) do not move, and no arc reaches past one;
 * - a station that slides along the road takes the source height at its new place, so the
 *   route stays consistent with the terrain and the baked road meshes it is projected on.
 */
export interface SmoothablePoint extends Geodetic { chainage: number; width: number; structure?: string }
export interface CentrelineSmoothing {
  /** Furthest any station may end up from the source line (it may slide along it). */
  maxShiftM: number;
  /** Turns smaller than this are left alone (densified points on a straight chord). */
  minTurnDeg: number;
  /** Points that must not move. */
  pinned?: (point: SmoothablePoint, index: number) => boolean;
  /**
   * Two opposite corners at least this sharp, closer than `jogLengthM`, are a sideways
   * jog in the source line (a join between two digitised pieces), not a road shape.
   * The jog is replaced by a straight line, which may move its points up to `maxJogShiftM`.
   */
  jogTurnDeg: number;
  jogLengthM: number;
  /** Length of road either side of a jog that eases into the sideways shift. */
  jogLeadM: number;
  maxJogShiftM: number;
  /** Each rounded corner's change in length is spread over at least this far either side. */
  spreadM: number;
  /** An arc reaches no further than this from its corner (default: no limit). On straights of many
   * kilometres the source line bends with the Earth's meridians, too little for a corner but by
   * decimetres in all, so an arc must not assume a straight chord that long. */
  maxReachM?: number;
}
export const DEFAULT_CENTRELINE_SMOOTHING: CentrelineSmoothing = { maxShiftM: 1.5, minTurnDeg: .05, jogTurnDeg: 45, jogLengthM: 40, jogLeadM: 60, maxJogShiftM: 12, spreadM: 60 };

export interface SmoothingReport { points: number; corners: number; jogs: Array<{ fromChainage: number; toChainage: number }>; movedPoints: number; maxShiftM: number; maxTurnBeforeDegPer10m: number; maxTurnAfterDegPer10m: number }

function turnPer10m(xs: Float64Array, zs: Float64Array): number {
  let worst = 0;
  for (let i = 1; i + 1 < xs.length; i++) {
    const h0 = Math.atan2(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!), h1 = Math.atan2(xs[i + 1]! - xs[i]!, zs[i + 1]! - zs[i]!);
    let d = h1 - h0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const span = (Math.hypot(xs[i + 1]! - xs[i]!, zs[i + 1]! - zs[i]!) + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!)) / 2;
    worst = Math.max(worst, Math.abs(d) * 180 / Math.PI * 10 / Math.max(span, 10));
  }
  return worst;
}

/** A stretch of source polyline [s0, s1] replaced by a curve of length `length`. */
/** A jog's extra chainage is spread this thinly (metres per metre) along the road either side. */
const JOG_SPREAD_RATE = .0005;
interface Piece { s0: number; s1: number; length: number; jog?: boolean; at(u: number): [number, number] }

/** Round polyline corners in place. Returns what changed. */
export function smoothCentreline(points: SmoothablePoint[], origin: Geodetic, options: Partial<CentrelineSmoothing> = {}): SmoothingReport {
  const o = { ...DEFAULT_CENTRELINE_SMOOTHING, ...options }, n = points.length;
  if (n < 3) return { points: n, corners: 0, jogs: [], movedPoints: 0, maxShiftM: 0, maxTurnBeforeDegPer10m: 0, maxTurnAfterDegPer10m: 0 };
  const frame = new LocalFrame(origin), local = points.map(p => frame.toLocal(p));
  const x0 = Float64Array.from(local, p => p.x), z0 = Float64Array.from(local, p => p.z);
  const pinned = points.map((p, i) => i === 0 || i === n - 1 || (o.pinned?.(p, i) ?? false));
  const S = new Float64Array(n);
  for (let i = 1; i < n; i++) S[i] = S[i - 1]! + Math.hypot(x0[i]! - x0[i - 1]!, z0[i]! - z0[i - 1]!);
  const heading = (i: number) => Math.atan2(x0[i + 1]! - x0[i]!, z0[i + 1]! - z0[i]!);
  const wrap = (d: number) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const corners: number[] = [];
  for (let i = 1; i + 1 < n; i++) if (Math.abs(wrap(heading(i) - heading(i - 1))) * 180 / Math.PI >= o.minTurnDeg) corners.push(i);
  // Sideways jogs: replace the stretch between the two opposite corners (plus a lead-in
  // on each side) by a straight line, and keep fillets out of it.
  const turnAt = (i: number) => wrap(heading(i) - heading(i - 1));
  const jogs: Array<{ a: number; b: number; s0: number; s1: number }> = [];
  for (let k = 0; k + 1 < corners.length; k++) {
    const a = corners[k]!, b = corners[k + 1]!, ta = turnAt(a), tb = turnAt(b);
    if (Math.sign(ta) === Math.sign(tb) || S[b]! - S[a]! > o.jogLengthM) continue;
    if (Math.min(Math.abs(ta), Math.abs(tb)) * 180 / Math.PI < o.jogTurnDeg) continue;
    const s0 = Math.max(0, S[a]! - o.jogLeadM), s1 = Math.min(S[n - 1]!, S[b]! + o.jogLeadM);
    if (pinned.some((pin, i) => pin && S[i]! > s0 && S[i]! < s1)) continue;
    jogs.push({ a, b, s0, s1 }); k++;
  }
  const inJog = (s: number) => jogs.some(j => s > j.s0 - 1e-9 && s < j.s1 + 1e-9);
  // Distance from a moved station to the source line: stations may slide along the road
  // (a jog's extra chainage is spread over kilometres), but not away from it.
  const offLine = (i: number, x: number, z: number) => {
    let best = Infinity;
    for (let j = Math.max(0, i - 12); j < Math.min(n - 1, i + 12); j++) {
      const ex = x0[j + 1]! - x0[j]!, ez = z0[j + 1]! - z0[j]!, l2 = ex * ex + ez * ez;
      const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - x0[j]!) * ex + (z - z0[j]!) * ez) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - x0[j]! - ex * u, z - z0[j]! - ez * u));
    }
    return best;
  };
  // Nearest pinned point at or before / after each index.
  const pinBefore = new Int32Array(n), pinAfter = new Int32Array(n);
  for (let i = 0, last = 0; i < n; i++) { if (pinned[i]) last = i; pinBefore[i] = last; }
  for (let i = n - 1, next = n - 1; i >= 0; i--) { if (pinned[i]) next = i; pinAfter[i] = next; }
  // Per-corner cap on the apex move; lowered where a corner would break the station budget.
  const cap = new Map<number, number>(corners.map(c => [c, o.maxShiftM * .9]));

  const sourceAt = (s: number): [number, number] => {
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m]! <= s) a = m; else b = m; }
    const u = S[b]! > S[a]! ? Math.max(0, Math.min(1, (s - S[a]!) / (S[b]! - S[a]!))) : 0;
    return [x0[a]! + (x0[b]! - x0[a]!) * u, z0[a]! + (z0[b]! - z0[a]!) * u];
  };
  const directionAt = (s: number) => {
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m]! <= s) a = m; else b = m; }
    return heading(a);
  };
  /** A piece whose curve f(u), u in [0, 1], is walked at constant speed. */
  const evenPiece = (s0: number, s1: number, f: (u: number) => [number, number]): Piece => {
    const steps = 256, table = new Float64Array(steps + 1);
    let [px, pz] = f(0);
    for (let k = 1; k <= steps; k++) { const [qx, qz] = f(k / steps); table[k] = table[k - 1]! + Math.hypot(qx - px, qz - pz); px = qx; pz = qz; }
    const length = table[steps]!;
    return { s0, s1, length, at: v => {
      const target = v * length;
      let lo = 0, hi = steps;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (table[m]! <= target) lo = m; else hi = m; }
      const span = table[hi]! - table[lo]!, u = (lo + (span > 0 ? (target - table[lo]!) / span : 0)) / steps;
      return f(u);
    } };
  };
  const build = () => {
    const pieces: Piece[] = [];
    for (const j of jogs) {
      // Carry on along the road before the jog, then ease (smoothstep) across to the road after it.
      const [ax, az] = sourceAt(j.s0), [bx, bz] = sourceAt(j.s1), len = Math.hypot(bx - ax, bz - az);
      const ha = directionAt(j.s0), hb = directionAt(j.s1 - 1e-6);
      pieces.push({ jog: true, ...evenPiece(j.s0, j.s1, u => {
        const w = u * u * (3 - 2 * u);
        const l1x = ax + Math.sin(ha) * u * len, l1z = az + Math.cos(ha) * u * len;
        const l2x = bx - Math.sin(hb) * (1 - u) * len, l2z = bz - Math.cos(hb) * (1 - u) * len;
        return [l1x + (l2x - l1x) * w, l1z + (l2z - l1z) * w];
      }) });
    }
    corners.forEach((c, k) => {
      if (pinned[c] || inJog(S[c]!)) return;
      const prev = corners[k - 1], next = corners[k + 1];
      let reach = Math.min(S[c]! - S[pinBefore[c]!]!, S[pinAfter[c]!]! - S[c]!);
      if (prev !== undefined) reach = Math.min(reach, (S[c]! - S[prev]!) / (pinned[prev] || inJog(S[prev]!) ? 1 : 2));
      if (next !== undefined) reach = Math.min(reach, (S[next]! - S[c]!) / (pinned[next] || inJog(S[next]!) ? 1 : 2));
      for (const j of jogs) reach = Math.min(reach, j.s1 <= S[c]! ? S[c]! - j.s1 : j.s0 >= S[c]! ? j.s0 - S[c]! : 0);
      if (o.maxReachM !== undefined) reach = Math.min(reach, o.maxReachM);
      const hIn = heading(c - 1), turn = wrap(heading(c) - hIn), theta = Math.abs(turn), half = theta / 2;
      if (theta < 1e-6) return;
      let t = reach * .999, r = t / Math.tan(half);
      const limit = cap.get(c)!, apex = 1 / Math.cos(half) - 1;
      if (r * apex > limit) { r = limit / apex; t = r * Math.tan(half); }
      if (t < .5) return;
      const sign = Math.sign(turn), ax = x0[c]! - Math.sin(hIn) * t, az = z0[c]! - Math.cos(hIn) * t;
      // The stretch of polyline either side of the corner maps uniformly onto the arc.
      pieces.push({ s0: S[c]! - t, s1: S[c]! + t, length: r * theta, at: u => {
        const h = hIn + sign * u * theta;
        return [ax + sign * r * (Math.cos(hIn) - Math.cos(h)), az + sign * r * (Math.sin(h) - Math.sin(hIn))];
      } });
    });
    pieces.sort((a, b) => a.s0 - b.s0);
    const before = new Float64Array(pieces.length + 1);
    pieces.forEach((f, k) => { before[k + 1] = before[k]! + (f.s1 - f.s0) - f.length; });
    const firstAfter = (s: number) => { // first piece that starts at or after s
      let lo = 0, hi = pieces.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (pieces[m]!.s0 < s) lo = m + 1; else hi = m; }
      return lo;
    };
    // Polyline length removed by the pieces before a source station.
    const lost = (s: number) => {
      const k = firstAfter(s);
      if (k === 0) return 0;
      const f = pieces[k - 1]!, u = Math.min(1, (s - f.s0) / (f.s1 - f.s0));
      return before[k - 1]! + u * ((f.s1 - f.s0) - f.length);
    };
    const position = (s: number): [number, number] => {
      const k = firstAfter(s + 1e-12);
      const f = k > 0 ? pieces[k - 1]! : undefined;
      if (f && s <= f.s1) return f.at((s - f.s0) / (f.s1 - f.s0));
      return sourceAt(s);
    };
    // Spread each piece's lost length over a window around it (never past a pinned point)
    // so no segment changes length by more than a fraction of a percent.
    const smoothD = new Float64Array(n), step = new Float64Array(n + 1);
    const indexAt = (s: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (S[m]! < s) lo = m + 1; else hi = m; } return lo; };
    for (const f of pieces) {
      const loss = (f.s1 - f.s0) - f.length, centre = (f.s0 + f.s1) / 2, half = Math.max(o.spreadM, Math.abs(loss) / (2 * (f.jog ? JOG_SPREAD_RATE : .0015)), (f.s1 - f.s0) / 2);
      const k = indexAt(centre), lo = Math.max(centre - half, S[pinBefore[Math.max(0, k - 1)]!]!), hi = Math.min(centre + half, S[pinAfter[Math.min(n - 1, k)]!]!);
      const ia = indexAt(lo), ib = indexAt(hi + 1e-9);
      for (let i = ia; i < ib; i++) smoothD[i] = smoothD[i]! - loss * (S[i]! - lo) / Math.max(1e-9, hi - lo);
      step[ib] = step[ib]! - loss;
    }
    for (let i = 0, run = 0; i < n; i++) { run += step[i]!; smoothD[i] = smoothD[i]! + run; }
    // Find the source station whose curve length is S + smoothD (curve length is S − lost).
    const x = new Float64Array(n), z = new Float64Array(n), at = Float64Array.from(S);
    for (let i = 0; i < n; i++) {
      if (pinned[i]) { x[i] = x0[i]!; z[i] = z0[i]!; continue; }
      const target = S[i]! + smoothD[i]!;
      let lo = Math.max(0, S[i]! - 40), hi = Math.min(S[n - 1]!, S[i]! + 40);
      for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (m - lost(m) < target) lo = m; else hi = m; }
      at[i] = (lo + hi) / 2;
      [x[i], z[i]] = position(at[i]!);
    }
    return { x, z, at, pieces };
  };

  let result = build();
  for (let round = 0; round < 10; round++) {
    const { x, z } = result, bad = new Set<number>();
    for (let i = 1; i < n; i++) {
      const chord = points[i]!.chainage - points[i - 1]!.chainage;
      const was = Math.abs(Math.hypot(x0[i]! - x0[i - 1]!, z0[i]! - z0[i - 1]!) - chord);
      const now = Math.abs(Math.hypot(x[i]! - x[i - 1]!, z[i]! - z[i - 1]!) - chord);
      if (now > Math.max(chord * .0048, was + 1e-6)) bad.add(i);
      if (offLine(i, x[i]!, z[i]!) > (inJog(S[i]!) ? o.maxJogShiftM : o.maxShiftM)) bad.add(i);
    }
    if (!bad.size) break;
    // Halve the corners that can reach a failing station (fillet zone plus the spread radius).
    // Not where a jog's chainage is being spread: stations slide along the road there, and
    // a corner left sharp would be cut by the sliding stations.
    const sliding = result.pieces.filter(f => f.jog).map(f => { const half = ((f.s1 - f.s0) - f.length) / (2 * JOG_SPREAD_RATE); return [(f.s0 + f.s1) / 2 - half, (f.s0 + f.s1) / 2 + half] as const; });
    for (const c of corners) {
      if (sliding.some(([a, b]) => S[c]! > a && S[c]! < b) && cap.get(c)! < o.maxShiftM * .2) continue;
      for (const i of bad) if (Math.abs(S[c]! - S[i]!) < 200) { cap.set(c, cap.get(c)! / 2); break; }
    }
    result = build();
    if (round === 9) {
      // Last resort: leave any corner that still fails as the source drew it.
      for (const c of corners) for (const i of bad) if (Math.abs(S[c]! - S[i]!) < 200 && !sliding.some(([a, b]) => S[c]! > a && S[c]! < b)) cap.set(c, 0);
      result = build();
    }
  }
  const { x, z, at, pieces } = result;
  const heights = points.map(p => p.height);
  const heightAt = (s: number) => {
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m]! <= s) a = m; else b = m; }
    const u = S[b]! > S[a]! ? Math.max(0, Math.min(1, (s - S[a]!) / (S[b]! - S[a]!))) : 0;
    return heights[a]! + (heights[b]! - heights[a]!) * u;
  };
  let moved = 0, maxShift = 0;
  for (let i = 0; i < n; i++) {
    if (Math.hypot(x[i]! - x0[i]!, z[i]! - z0[i]!) < 1e-5) continue;
    moved++;
    if (!inJog(S[i]!)) maxShift = Math.max(maxShift, offLine(i, x[i]!, z[i]!));
    const g = frame.toGlobal({ x: x[i]!, y: local[i]!.y, z: z[i]! });
    points[i]!.lat = g.lat; points[i]!.lon = g.lon;
    if (Math.abs(at[i]! - S[i]!) > 1e-3) points[i]!.height = heightAt(at[i]!);
  }
  return { points: n, corners: pieces.length - jogs.length, jogs: jogs.map(j => ({ fromChainage: points[j.a]!.chainage, toChainage: points[j.b]!.chainage })), movedPoints: moved, maxShiftM: maxShift, maxTurnBeforeDegPer10m: turnPer10m(x0, z0), maxTurnAfterDegPer10m: turnPer10m(x, z) };
}

/**
 * Taper width changes: no point narrows faster than `maxRate` metres of width per
 * metre of chainage (3.6 m over 180 m by default, a typical freeway lane taper). Narrow
 * points next to a wider section are widened, so lanes are added before they are
 * needed and dropped after; nothing is ever made narrower than its source.
 */
export function taperWidths(points: { chainage: number; width: number }[], maxRate = .02): number {
  let changed = 0;
  const raise = (i: number, j: number) => {
    const allowed = points[j]!.width - maxRate * Math.abs(points[j]!.chainage - points[i]!.chainage);
    if (points[i]!.width < allowed - 1e-9) { points[i]!.width = allowed; changed++; }
  };
  for (let i = 1; i < points.length; i++) raise(i, i - 1);
  for (let i = points.length - 2; i >= 0; i--) raise(i, i + 1);
  return changed;
}

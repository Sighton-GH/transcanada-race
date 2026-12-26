/**
 * No open edges beside the road. Pavement and shoulders are sheets, and here and there one ends a hand or more above the
 * ground: where a verge stops, where two ramps part, where a road bends away from its bank. A car that slid off could not
 * get back on (its floor met the end of the sheet and it stopped dead), and from the side the road looked as thin as paper.
 * After everything of a tile is laid, this finds each such edge and slopes the ground up to it.
 */
import { SurfaceSampler } from './surface-sampler';

export interface ApronSurface { positions: Float32Array; indices: Uint32Array }
/** A drop this small is no edge to catch on. */
export const EDGE_STEP_M = .06;
/** A drop higher than this is a wall or a bridge's side, not a missing slope. */
export const EDGE_WALL_M = 2.2;
/** Metres out for each metre down. */
const RUN = 2.5, BURY_M = .15, LEAST_M = .4, WELD = 50, LOOK_M = .1;
/** The slope starts a finger's width under the edge, so it never shows through the pavement. */
const TOP_M = .02;
/** Where there is no room for a slope its foot stays this close to the edge. */
const TIGHT_M = .03, PIECE_M = 5;

interface Corner { x: number; y: number; z: number; ox: number; oz: number; foot?: number }

/** A face that no wheel can climb closes an edge to the eye, not to a car: the edge above it counts as open. */
function tooSteep(a: Corner, b: Corner, c: Corner): boolean {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z, up = uz * vx - ux * vz;
  return Math.abs(up) < .45 * Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx);
}

/** Slopes for the open edges of the pavement and of the ground itself, down to what lies beside them. */
export function edgeAprons(pavement: readonly ApronSurface[], ground: ApronSurface): ApronSurface {
  const sheets = [...pavement, ground];
  const corners: Corner[] = [], byPlace = new Map<string, number>(), sides = new Map<number, { a: number; b: number; count: number; inX: number; inZ: number }>();
  for (const { positions: p, indices } of sheets) {
    const own = new Int32Array(p.length / 3).fill(-1);
    const corner = (v: number) => {
      if (own[v]! >= 0) return own[v]!;
      const x = p[v * 3]!, y = p[v * 3 + 1]!, z = p[v * 3 + 2]!, key = `${Math.round(x * WELD)},${Math.round(y * WELD)},${Math.round(z * WELD)}`; let at = byPlace.get(key);
      if (at === undefined) { at = corners.length; corners.push({ x, y, z, ox: 0, oz: 0 }); byPlace.set(key, at); }
      return own[v] = at;
    };
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const t = [corner(indices[i]!), corner(indices[i + 1]!), corner(indices[i + 2]!)] as const; if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0] || tooSteep(corners[t[0]]!, corners[t[1]]!, corners[t[2]]!)) continue;
      const inX = (corners[t[0]]!.x + corners[t[1]]!.x + corners[t[2]]!.x) / 3, inZ = (corners[t[0]]!.z + corners[t[1]]!.z + corners[t[2]]!.z) / 3;
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as const) {
        const key = Math.min(a, b) * 4194304 + Math.max(a, b), side = sides.get(key); if (side) side.count++; else sides.set(key, { a, b, count: 1, inX, inZ });
      }
    }
  }
  const edges: { a: number; b: number; ox: number; oz: number }[] = [];
  for (const { a, b, count, inX, inZ } of sides.values()) {
    if (count !== 1) continue;
    const p = corners[a]!, q = corners[b]!, dx = q.x - p.x, dz = q.z - p.z, long = Math.hypot(dx, dz); if (long < .02) continue;
    const s = (inX - p.x) * dz - (inZ - p.z) * dx > 0 ? -1 : 1, ox = s * dz / long, oz = -s * dx / long;
    edges.push({ a, b, ox, oz }); for (const c of [p, q]) { c.ox += ox; c.oz += oz; }
  }
  const all = new SurfaceSampler(sheets, 16), paved = new SurfaceSampler(pavement, 16);
  /** Height of what a wheel would stand on just past the edge, if that lies lower but not a wall's height lower. */
  const beyond = (x: number, y: number, z: number) => { const at = all.sample(x, z, y - 60, y + .3)?.height; return at === undefined || y - at > EDGE_WALL_M ? undefined : at; };
  const drops = ({ a, b, ox, oz }: { a: number; b: number; ox: number; oz: number }) => {
    const p = corners[a]!, q = corners[b]!, n = Math.min(6, Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 2)));
    for (let k = 0; k <= n; k++) { const t = .04 + .92 * k / n, y = p.y + (q.y - p.y) * t, at = beyond(p.x + (q.x - p.x) * t + ox * LOOK_M, y, p.z + (q.z - p.z) * t + oz * LOOK_M); if (at !== undefined && y - at > EDGE_STEP_M) return true; }
    return false;
  };
  const positions: number[] = [], indices: number[] = [], tops = new Map<number, number>(), tight = new Set<number>();
  /** The edge's corner and the foot of its slope, as two vertices. */
  const slope = (c: number): number => {
    const known = tops.get(c); if (known !== undefined) return known;
    const at = corners[c]!, long = Math.hypot(at.ox, at.oz) || 1, ox = at.ox / long, oz = at.oz / long;
    // Out until it meets the ground; short of a wall's edge, and short of a lower road beside it, whose edge it then lies under.
    let out = TIGHT_M, y = at.y - .4;
    for (let d = LOOK_M; d <= LEAST_M + EDGE_WALL_M * RUN; d += .15) {
      const x = at.x + ox * d, z = at.z + oz * d, h = beyond(x, at.y, z); if (h === undefined) break;
      out = d; y = h; if (d >= LEAST_M && at.y - (d - LEAST_M) / RUN <= h || paved.sample(x, z, at.y - EDGE_WALL_M, at.y + .3)) break;
    }
    const v = positions.length / 3; positions.push(at.x, at.y - TOP_M, at.z, at.x + ox * out, Math.min(y, at.y) - BURY_M, at.z + oz * out); tops.set(c, v); if (out === TIGHT_M) tight.add(v); return v;
  };
  /** Whether the slope between two corners would lie on another road beside this one. */
  const overRoad = (p: number, q: number) => {
    const at = (v: number, k: number) => positions[v * 3 + k]!, mix = (k: number, along: number, out: number) => (at(p, k) * (1 - along) + at(q, k) * along) * (1 - out) + (at(p + 1, k) * (1 - along) + at(q + 1, k) * along) * out, n = Math.max(2, Math.ceil(Math.hypot(at(q, 0) - at(p, 0), at(q, 2) - at(p, 2)) / .7));
    for (let a = 0; a <= n; a++) for (const out of [.1, .2, .3, .4, .5, .6, .7, .8, .9, 1, 1.08]) { const y = mix(1, a / n, out), road = paved.sample(mix(0, a / n, out), mix(2, a / n, out), y - EDGE_WALL_M, y + .08)?.height; if (road !== undefined) return true; }
    return false;
  };
  const open = edges.filter(drops).map(edge => ({ edge, p: slope(edge.a), q: slope(edge.b) }));
  const back = (v: number) => {
    const f = (v + 1) * 3, dx = positions[f]! - positions[v * 3]!, dz = positions[f + 2]! - positions[v * 3 + 2]!, long = Math.hypot(dx, dz) || 1;
    if (tight.has(v)) return; tight.add(v); positions[f] = positions[v * 3]! + dx / long * TIGHT_M; positions[f + 2] = positions[v * 3 + 2]! + dz / long * TIGHT_M;
  };
  // A slope that would reach over another road is taken back to the edge, and so is one that ends in the air, beside a wall:
  // the slopes beside it taper off to there, so none is open at its side.
  for (const { p, q } of open) if (overRoad(p, q)) { back(p); back(q); }
  const sloped = new Set(open.map(o => o.edge));
  for (const edge of edges) if (!sloped.has(edge)) for (const c of [edge.a, edge.b]) { const v = tops.get(c); if (v !== undefined && positions[v * 3 + 1]! - positions[v * 3 + 4]! > BURY_M + .15) back(v); }
  for (const { edge, p, q } of open) {
    const P = corners[edge.a]!, Q = corners[edge.b]!; if (tight.has(p) && tight.has(q)) continue;
    // In lengths of a few metres (a needle of a triangle has no level of its own), facing up, whichever way the edge runs.
    const n = Math.ceil(Math.hypot(Q.x - P.x, Q.z - P.z) / PIECE_M), up = (Q.x - P.x) * edge.oz - (Q.z - P.z) * edge.ox < 0; let u = p;
    for (let k = 1; k <= n; k++) {
      let v = q;
      if (k < n) {
        v = positions.length / 3; for (const o of [0, 1]) for (const c of [0, 1, 2]) positions.push(positions[(p + o) * 3 + c]! + (positions[(q + o) * 3 + c]! - positions[(p + o) * 3 + c]!) * k / n);
        // Its foot goes into the ground that lies there.
        const f = (v + 1) * 3, h = beyond(positions[f]!, positions[v * 3 + 1]! + TOP_M, positions[f + 2]!); if (h !== undefined) positions[f + 1] = Math.min(positions[f + 1]!, h - BURY_M);
      }
      if (up) indices.push(u, v, u + 1, v, v + 1, u + 1); else indices.push(u, u + 1, v, v, u + 1, v + 1); u = v;
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

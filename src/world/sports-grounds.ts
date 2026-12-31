/**
 * What stands on the sports grounds that the map outlines: goals and lines on a playing field, a backstop and a dirt
 * infield on a ball diamond, a net or hoops on a court. The outline says which it is, by its size and its shape, so any
 * new stretch of the map gets them without a list of its own.
 */
import { LAND } from './land-classes';
import type { Rgb, ThingBuilder, ThingsInput } from './land-things';
import { LAND_CELL_M as CELL_M, type OpenCell } from './land-map';

type Area = OpenCell['areas'][number];
export type Ground = { readonly kind: 'field' | 'court'; readonly x: number; readonly z: number; /** Along its length. */ readonly turn: number; readonly long: number; readonly wide: number }
  | { readonly kind: 'diamond'; /** Home plate. */ readonly x: number; readonly z: number; /** From home plate to the middle of the outfield. */ readonly turn: number; readonly long: number };

/** Nothing of this is seen from farther off. */
const REACH_M = 300, LINES_M = 170, LEVEL_M = 1.6;
const WHITE: Rgb = [226, 227, 222], STEEL: Rgb = [128, 134, 136], DIRT: Rgb = [118, 98, 79], RED: Rgb = [176, 66, 40];

/** What an outline of a mapped pitch is, or null where it is no one ground: too small, too broken or several in one. */
export function groundOf(area: Pick<Area, 'edges' | 'bearing'>): Ground | null {
  const { edges } = area, corners: { x: number; z: number }[] = []; let twice = 0, u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const c = Math.cos(area.bearing), s = Math.sin(area.bearing);
  for (let k = 0; k < edges.length; k += 4) {
    const x = edges[k]!, z = edges[k + 1]!, u = x * c + z * s, v = z * c - x * s; corners.push({ x, z }); twice += x * edges[k + 3]! - edges[k + 2]! * z;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const across = u1 - u0, up = v1 - v0, long = Math.max(across, up), wide = Math.min(across, up), full = Math.abs(twice) / 2 / (long * wide || 1), u = (u0 + u1) / 2, v = (v0 + v1) / 2, x = u * c - v * s, z = u * s + v * c, turn = area.bearing + (across >= up ? 0 : Math.PI / 2);
  if (corners.length < 3 || long > 190) return null;
  // A diamond is a quarter of a circle or nearly square: home plate is where two long straight sides meet at right angles.
  if (long / wide < 1.42 && long > 48 && long < 150) {
    const n = corners.length; let home: Ground | null = null, best = 0;
    for (let i = 0; i < n; i++) {
      const p = corners[i]!, a = corners[(i + n - 1) % n]!, b = corners[(i + 1) % n]!, la = Math.hypot(a.x - p.x, a.z - p.z), lb = Math.hypot(b.x - p.x, b.z - p.z), least = Math.min(la, lb); if (least < 22) continue;
      const cos = ((a.x - p.x) * (b.x - p.x) + (a.z - p.z) * (b.z - p.z)) / la / lb; if (Math.abs(cos) > .34) continue;
      const dx = (a.x - p.x) / la + (b.x - p.x) / lb, dz = (a.z - p.z) / la + (b.z - p.z) / lb, score = least * (1 - Math.abs(cos)); if (score > best) { best = score; home = { kind: 'diamond', x: p.x + dx * 8, z: p.z + dz * 8, turn: Math.atan2(dz, dx), long: Math.min(long, 90) }; }
    }
    if (home) return home;
  }
  if (full < .8) return null;
  if (long >= 52 && wide >= 30 && long / wide < 2.6) return { kind: 'field', x, z, turn, long, wide };
  if (long >= 18 && long < 52 && wide >= 9 && wide < 32 && long / wide < 2.6) return { kind: 'court', x, z, turn, long, wide };
  return null;
}

/** Places all over a ground, along and across it. */
function samples(ground: Ground): [number, number][] {
  const out: [number, number][] = [];
  if (ground.kind === 'diamond') { const r = Math.min(ground.long * .6, 45); for (let i = 0; i <= 4; i++) for (const t of [.12, .35, .6, .8, 1]) { const a = (i / 4 - .5) * Math.PI / 2 * .98; out.push([Math.cos(a) * r * t, Math.sin(a) * r * t]); } return out; }
  for (let i = -3; i <= 3; i++) for (let j = -2; j <= 2; j++) out.push([i / 3 * ground.long * .45, j / 2 * ground.wide * .44]);
  return out;
}

export function sportsGrounds(input: ThingsInput, out: ThingBuilder): void {
  const { anchor, bounds: b, sampler, use } = input;
  for (const cell of input.cells) for (const area of cell.areas) {
    if (area.kind !== LAND.pitch || area.x1 < b.x0 || area.x0 > b.x1 || area.z1 < b.z0 || area.z0 > b.z1) continue;
    // A piece that the edge of a cell cut off shows no shape of its own.
    if (area.x0 < cell.x || area.z0 < cell.z || area.x1 > cell.x + CELL_M || area.z1 > cell.z + CELL_M) continue;
    const ground = groundOf(area); if (!ground || ground.x < b.x0 || ground.x >= b.x1 || ground.z < b.z0 || ground.z >= b.z1) continue;
    const away = input.beyondVerge(ground.x, ground.z); if (away < 6 || away > REACH_M) continue;
    const c = Math.cos(ground.turn), s = Math.sin(ground.turn), foot = sampler.sampleHeight(ground.x - anchor.x, ground.z - anchor.z); if (foot === undefined) continue;
    /** A place on it, `u` along and `v` across, on the ground there; null where something else is or the ground falls away. */
    const place = (u: number, v: number, up = 0): [number, number, number] | null => {
      const X = ground.x + u * c - v * s, Z = ground.z + u * s + v * c, y = sampler.sampleHeight(X - anchor.x, Z - anchor.z);
      return y === undefined || Math.abs(y - foot) > LEVEL_M || use.at(X, Z) !== LAND.pitch || input.taken(X, Z) || input.built(X, Z) ? null : [X - anchor.x, y + up, Z - anchor.z];
    };
    // A ground is whole or it isn't there: half a goal line by a ditch, or bases in a hedge, look like a mistake.
    if (!samples(ground).every(([u, v]) => place(u, v))) continue;
    const bar = (p: Corner, q: Corner, high: number, half: number, rgb: Rgb) => out.line({ x: p[0], y: p[1] + high, z: p[2] }, { x: q[0], y: q[1] + high, z: q[2] }, half, rgb, true);
    // As lines and not as strips: a hand's breadth of paint is less than a pixel from the highway, and would flicker.
    const paint = (u: number, v: number, U: number, V: number, half: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(U - u, V - v) / 5));
      for (let k = 0; k < n; k++) { const p = place(u + (U - u) * k / n, v + (V - v) * k / n), q = place(u + (U - u) * (k + 1) / n, v + (V - v) * (k + 1) / n); if (p && q) bar(p, q, .05, half, WHITE); }
    };
    const post = (p: Corner, high: number, half: number, rgb: Rgb) => { out.begin(p[0], p[2], true, true); const done = out.post(undefined, true); out.solid(p[0], p[1], p[2], 0, half, high); out.box(p[0], p[1], p[2], half * 2, half * 2, high, ground.turn, rgb, rgb, 0, 0, 0, .3); done(); };
    const near = away < LINES_M;
    if (ground.kind === 'diamond') {
      // The dirt between the bases, home plate and first and third a quarter turn apart.
      if (near) {
        out.begin(ground.x - anchor.x, ground.z - anchor.z, false); const R = [0, 5, 11, 17, 23, 28].map(r => r * Math.min(1, ground.long / 80)), n = 8;
        for (let j = 1; j < R.length; j++) for (let i = 0; i < n; i++) {
          const at = (r: number, t: number) => { const a = (t / n - .5) * Math.PI / 2 * 1.06; return place(Math.cos(a) * r, Math.sin(a) * r, .035); }, q = [at(R[j - 1]!, i), at(R[j]!, i), at(R[j]!, i + 1), at(R[j - 1]!, i + 1)];
          // Grass grows inside the bases.
          if (j > 1 && j < 4 && i > 0 && i < n - 1) continue; if (q.every(p => p)) out.face(up((j === 1 ? q.slice(1) : q) as Corner[]), DIRT);
        }
        for (const side of [-1, 1]) paint(1, side, Math.min(ground.long * .42, 32), side * Math.min(ground.long * .42, 32), .06);
      }
      // The fence behind the batter: three panels.
      const fence = [[-3.2, -6.4], [-6, -2.6], [-6, 2.6], [-3.2, 6.4]].map(([u, v]) => place(u!, v!));
      if (fence.every(p => p)) { const f = fence as Corner[]; f.forEach(p => post(p, 5.2, .05, STEEL)); for (let k = 1; k < 4; k++) { out.begin(f[k]![0], f[k]![2], true); for (let h = .4; h < 5.3; h += .8) bar(f[k - 1]!, f[k]!, h, .018, STEEL); } }
      continue;
    }
    const L = ground.long / 2, W = ground.wide / 2;
    if (ground.kind === 'field') {
      const l = L - Math.min(5, L * .08), w = W - Math.min(4, W * .08);
      if (near) { out.begin(ground.x - anchor.x, ground.z - anchor.z, false); for (const e of [-1, 1]) { paint(-l, e * w, l, e * w, .06); paint(e * l, -w, e * l, w, .06); const box = Math.min(20, w * .8), deep = Math.min(16.5, l * .32); paint(e * (l - deep), -box, e * (l - deep), box, .06); for (const f of [-1, 1]) paint(e * (l - deep), f * box, e * l, f * box, .06); } paint(0, -w, 0, w, .06); }
      const half = ground.long > 80 ? 3.66 : 2.5, high = ground.long > 80 ? 2.44 : 2;
      for (const e of [-1, 1]) {
        const [p, q, r, t] = [place(e * l, -half), place(e * l, half), place(e * (l + 1.8), -half), place(e * (l + 1.8), half)]; if (!p || !q) continue;
        post(p, high, .06, WHITE); post(q, high, .06, WHITE); out.begin(p[0], p[2], true); out.line({ x: p[0], y: p[1] + high, z: p[2] }, { x: q[0], y: q[1] + high, z: q[2] }, .06, WHITE);
        if (r && t) { bar([p[0], p[1] + high, p[2]], r, 0, .02, STEEL); bar([q[0], q[1] + high, q[2]], t, 0, .02, STEEL); bar(r, t, .03, .025, WHITE); }
      }
    } else {
      const slim = ground.long / ground.wide > 1.7 && ground.long < 42;
      if (near) { out.begin(ground.x - anchor.x, ground.z - anchor.z, false); const l = Math.min(L * .84, 14), w = Math.min(W * .74, 7.5); for (const e of [-1, 1]) { paint(-l, e * w, l, e * w, .04); paint(e * l, -w, e * l, w, .04); } if (!slim) paint(0, -w, 0, w, .04); }
      if (slim) { const w = Math.min(W * .8, 6.4), p = place(0, -w), q = place(0, w); if (p && q) { post(p, 1.07, .045, STEEL); post(q, 1.07, .045, STEEL); out.begin(p[0], p[2], true); for (let h = .15; h < 1.1; h += .13) bar(p, q, h, h > .99 ? .03 : .008, h > .99 ? WHITE : STEEL); } }
      else for (const e of [-1, 1]) { const p = place(e * Math.min(L * .9, 14.4), 0), q = place(e * Math.min(L * .9 - .9, 13.4), 0); if (!p || !q) continue; post(p, 3.4, .07, STEEL); out.begin(q[0], q[2], true); /* Two arms hold the board out over the court. */ for (const h of [3.05, 3.34]) out.line({ x: p[0], y: p[1] + h, z: p[2] }, { x: q[0], y: q[1] + h, z: q[2] }, .035, STEEL); out.box(q[0], q[1] + 2.9, q[2], .05, 1.8, 1.05, ground.turn, WHITE, WHITE, 0, 0, 0, 0); out.box(q[0] - c * e * .3, q[1] + 3.05, q[2] - s * e * .3, .45, .45, .03, ground.turn, RED, RED, 0, 0, 0, 0); }
    }
  }
}
type Corner = [number, number, number];
/** The corners in the order that shows them from above. */
const up = (q: Corner[]): Corner[] => { const [a, b, c] = q as [Corner, Corner, Corner]; return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0 ? q : q.reverse(); };

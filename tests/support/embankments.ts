/** Earth against the bridges of the mapped roads: how it lies along each wing wall and abutment of the ground as drawn. */
import { wingsOf } from '../../src/world/road-link-meshes';
import { linkPlans, type LinkRow } from '../../src/world/road-links';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles, type DrawnTile } from './ground-tiles';
import { placed } from './link-clearance';

/** Looked at every so far along a wall. */
const STEP_M = .5;
/** A heap: earth that stands this much higher at a wall than within this distance on both sides along it. */
const HEAP_M = 1.1, HEAP_REACH_M = 5;
/** A wall's foot may show this little of itself above the ground. */
const HANGS_M = .06;
export interface Fault { link: string; km: number; what: 'heap' | 'hangs' | 'steep'; m: number; /** Where the wall stands: metres right of the highway, and above it. */ right: number; up: number }
export interface Embankments { ends: number; walls: number; faults: Fault[] }

// Each side spans only ten samples. Scan them without allocating subarrays.
function low(h: readonly (number | undefined)[], start: number, end: number): number {
  let min = Infinity;
  for (let i = Math.max(0, start); i < end && i < h.length; i++) min = Math.min(min, h[i] ?? Infinity);
  return min;
}

export async function embankments(from: number, to: number, prepared?:Awaited<ReturnType<typeof drawnTiles>>): Promise<Embankments> {
  const { race, tiles } = prepared??await drawnTiles([[from, to]]), faults: Fault[] = [], of = (kind: string) => tiles.flatMap((t: DrawnTile) => t.surfaces.filter(s => s.kind === kind).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices })));
  const ground = new SurfaceSampler(of('terrain'), 8), feet = lowEdges(of('structure')); let ends = 0, walls = 0;
  for (const section of race.sections) {
    const route = section.world.route, move = route.frame.transformTo(race.route.frame);
    for (const plan of linkPlans(route, from - section.offsetM, to - section.offsetM)) for (const link of plan.links) {
      const rows = link.rows, wings = wingsOf(route, link), at = (r: LinkRow, o: number, t = 0) => move.point({ x: r.x + r.nx * o - r.nz * t, y: r.y + r.tilt * o, z: r.z + r.nz * o + r.nx * t }), found = (what: Fault['what'], r: LinkRow, m: number) => faults.push({ link: link.spec.id, km: Math.round(r.s + section.offsetM) / 1000, what, m: Math.round(m * 100) / 100, right: Math.round(route.project(r.x, r.z, r.s, 400).lateral), up: Math.round((r.y - route.sample(r.s).y) * 10) / 10 });
      const inside = (r: LinkRow) => r.s + section.offsetM >= from && r.s + section.offsetM < to;
      for (const side of [1, -1] as const) for (let i = 1; i < rows.length; i++) {
        if (!wings[side][i] || !inside(rows[i]!)) continue;
        if (wings[side][i - 1] && inside(rows[i - 1]!)) continue; walls++;
        let last = i; while (last + 1 < rows.length && wings[side][last + 1]) last++;
        // Just outside the wall, from 6 m before it to 6 m past it.
        const line: { p: { x: number; y: number; z: number }; r: LinkRow; on: boolean }[] = [], off = (r: LinkRow, d: number) => (side > 0 ? r.right : r.left) + side * d;
        for (let k = Math.max(1, i - 2); k <= Math.min(rows.length - 1, last + 2); k++) { const a = rows[k - 1]!, b = rows[k]!, n = Math.max(1, Math.round((b.u - a.u) / STEP_M)), p = at(a, off(a, .75)), q = at(b, off(b, .75)); for (let j = 0; j < n; j++) line.push({ p: { x: p.x + (q.x - p.x) * j / n, y: p.y + (q.y - p.y) * j / n, z: p.z + (q.z - p.z) * j / n }, r: b, on: k >= i && k <= last }); }
        const h = line.map(({ p }) => ground.sampleHeight(p.x, p.z, -Infinity, p.y + .6)), reach = Math.round(HEAP_REACH_M / STEP_M); let heap = 0, where = rows[i]!;
        h.forEach((y, k) => { if (y === undefined || !line[k]!.on) return; const m = y - Math.max(low(h, k - reach, k), low(h, k + 1, k + reach + 1)); if (Number.isFinite(m) && m > heap) { heap = m; where = line[k]!.r; } });
        if (heap > HEAP_M) found('heap', where, heap);
        let hangs = 0, there = rows[i]!; for (let k = 0; k < line.length; k++) { const { p, r, on } = line[k]!; if (!on) continue; const y = h[k], foot = feet(p.x, p.z, p.y); if (y !== undefined && foot !== undefined && foot - y > hangs) { hangs = foot - y; there = r; } }
        if (hangs > HANGS_M) found('hangs', there, hangs);
      }
      // In front of the abutments, across the road.
      for (let i = 1; i < rows.length; i++) {
        if (rows[i]!.bridge === rows[i - 1]!.bridge || !inside(rows[i]!)) continue; const into = rows[i]!.bridge ? 1 : -1, row = rows[into > 0 ? i : i - 1]!; ends++;
        for (const t of [1, 2]) { const h: (number | undefined)[] = []; for (let o = row.left - 6; o <= row.right + 6; o += STEP_M) { const p = at(row, o, t * into); h.push(ground.sampleHeight(p.x, p.z, -Infinity, p.y - .3)); }
          const reach = Math.round(HEAP_REACH_M / STEP_M); let heap = 0; h.forEach((y, k) => { if (y === undefined) return; const m = y - Math.max(low(h, k - reach, k), low(h, k + 1, k + reach + 1)); if (Number.isFinite(m)) heap = Math.max(heap, m); });
          if (heap > HEAP_M) { found('heap', row, heap); break; } }
      }
    }
  }
  return { ends, walls, faults };
}

/** Height of the lowest upright face of the structures near a point, no more than 30 m under a height and well below it: up there are the edges of the deck and its railing. */
function lowEdges(surfaces: readonly { positions: Float64Array; indices: Uint32Array }[]): (x: number, z: number, top: number) => number | undefined {
  const CELL = .5, cells = new Map<string, number[]>(), put = (x: number, z: number, y: number) => { const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`, list = cells.get(key); if (list) list.push(y); else cells.set(key, [y]); };
  for (const { positions: p, indices } of surfaces) for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3] as [number, number, number], u = [0, 1, 2].map(k => p[b + k]! - p[a + k]!), v = [0, 1, 2].map(k => p[c + k]! - p[a + k]!);
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(...n); if (l < 1e-6 || Math.abs(n[1]!) / l > .2) continue;
    // The side whose ends lie lowest is the foot of this face.
    for (const [q, r] of [[a, b], [b, c], [c, a]] as const) { const o = a + b + c - q - r; if (Math.max(p[q + 1]!, p[r + 1]!) > p[o + 1]! - .05) continue; const m = Math.max(1, Math.ceil(Math.hypot(p[r]! - p[q]!, p[r + 2]! - p[q + 2]!) / .25)); for (let k = 0; k <= m; k++) put(p[q]! + (p[r]! - p[q]!) * k / m, p[q + 2]! + (p[r + 2]! - p[q + 2]!) * k / m, p[q + 1]! + (p[r + 1]! - p[q + 1]!) * k / m); }
  }
  return (x, z, top) => { let low: number | undefined; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const y of cells.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) ?? []) if (y > top - 30 && y < top - 1.8 && (low === undefined || y < low)) low = y; return low; };
}

import type { SurfaceMesh } from '../render/world';
import { flatM } from './flat';
import { SurfaceSampler, type IndexedSurface } from './surface-sampler';

/** An edge this far over what lies beside it shows a gap; above the second it belongs to a wall. */
const OPEN_M = .12, OPEN_MOST_M = 3;
/** How far a closing face leans out, how deep its foot goes into what lies there, and the longest one. */
const LEAN_M = .05, FOOT_M = .06, PART_M = .75;
/** On a longer edge the faces would be needles. */
const LONGEST_M = 7.5;

export interface VergeEnds { positions: number[]; uvs: number[]; indices: number[]; /** The triangle whose edge each face closes. */ of: number[] }
/**
 * Faces that close the open edges of a tile's ground. Where a verge ends beside a ramp's mouth, or lost a part that hung
 * over a pavement, one could look under it. A narrow face goes down from such an edge into the ground or the verge below.
 * `paved` is everything one drives on, in the ground's own frame. Indices count on from the ground's own points.
 */
export function vergeEnds(ground: IndexedSurface & { uvs?: readonly number[] }, paved: readonly IndexedSurface[]): VergeEnds {
  const { positions: p, indices, uvs } = ground, count = p.length / 3, out: VergeEnds = { positions: [], uvs: [], indices: [], of: [] };
  // Edges with one triangle, first by index and then by place: neighbouring verges share places but not points.
  const single = (corners: readonly number[], id: (v: number) => number): number[] => {
    const uses = new Map<number, number>(), key = (c: number) => { const a = id(indices[c]!), b = id(indices[c % 3 === 2 ? c - 2 : c + 1]!); return a === b ? -1 : Math.min(a, b) * count + Math.max(a, b); };
    for (const c of corners) { const k = key(c); uses.set(k, (uses.get(k) ?? 0) + 1); }
    return corners.filter(c => { const k = key(c); return k >= 0 && uses.get(k) === 1; });
  };
  const free = single(Array.from({ length: indices.length }, (_, c) => c), v => v), places = new Map<string, number>(), placed = new Map<number, number>();
  const placeOf = (v: number) => { let id = placed.get(v); if (id === undefined) { const key = `${Math.round(p[v * 3]! * 200)},${Math.round(p[v * 3 + 1]! * 200)},${Math.round(p[v * 3 + 2]! * 200)}`; id = places.get(key); if (id === undefined) places.set(key, id = v); placed.set(v, id); } return id; };
  const open = single(free, placeOf); if (!open.length) return out;
  const under = new SurfaceSampler([{ positions: p, indices }], 8), road = new SurfaceSampler(paved, 8);
  for (const c of open) {
    const t = Math.floor(c / 3), i = indices[c]!, j = indices[c % 3 === 2 ? c - 2 : c + 1]!, a = i * 3, b = j * 3, m = indices[t * 3 + (c + 2) % 3]! * 3;
    const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!, l = flatM(dx, dz); if (l < .3 || Math.hypot(l, dy) > LONGEST_M) continue;
    let nx = dz / l, nz = -dx / l; if ((p[m]! - p[a]!) * nx + (p[m + 2]! - p[a + 2]!) * nz > 0) { nx = -nx; nz = -nz; }
    const at = (u: number, aside: number) => [p[a]! + dx * u + nx * aside, p[a + 1]! + dy * u, p[a + 2]! + dz * u + nz * aside] as const;
    /** What lies beside a point of the edge, or null where that is as high as the edge, or far below it. */
    const beside = (u: number, aside: number): number | null => { const [x, y, z] = at(u, aside), found = under.sampleHeight(x, z, -Infinity, y + 6); return found === undefined || found > y - OPEN_M || found < y - OPEN_MOST_M ? null : found; };
    // Nothing may stand on a pavement, and under one the edge is out of sight.
    const clear = (u: number, floor: number) => ![.01, LEAN_M + .01].some(aside => { const [x, y, z] = at(u, aside); return road.sampleHeight(x, z, floor - .5, y + 6) !== undefined; });
    const parts = Math.max(1, Math.ceil(l / PART_M)), foot: Array<readonly [number, number, number]> = []; let gap = false;
    for (let n = 0; n <= parts; n++) {
      const u = n / parts, inner = Math.min(.98, Math.max(.02, u)), floor = beside(inner, LEAN_M), shut = floor === null || !clear(inner, floor), [x, y, z] = at(u, shut ? 0 : LEAN_M);
      gap ||= !shut; foot.push([x, shut ? y - .02 : Math.min(y - .02, floor - FOOT_M), z]);
    }
    if (!gap) continue;
    // One face on the whole edge, fanned out to the points of its foot: no seam in the edge itself.
    const v = count + out.positions.length / 3, apex = foot.reduce((best, q, n) => at(n / parts, 0)[1] - q[1] > at(best / parts, 0)[1] - foot[best]![1] ? n : best, 0), uvOf = (u: number) => { if (uvs?.length) out.uvs.push(uvs[i * 2]! + (uvs[j * 2]! - uvs[i * 2]!) * u, uvs[i * 2 + 1]! + (uvs[j * 2 + 1]! - uvs[i * 2 + 1]!) * u); };
    out.positions.push(...at(0, 0), ...at(1, 0)); uvOf(0); uvOf(1); foot.forEach((q, n) => { out.positions.push(...q); uvOf(n / parts); });
    // Seen from outside and above, whichever way the edge runs.
    const outward = dx * nz - dz * nx > 0, face = (x: number, y: number, z: number) => { out.indices.push(v + x, v + (outward ? z : y), v + (outward ? y : z)); out.of.push(t); };
    face(0, 1, 2 + apex);
    for (let n = 0; n < parts; n++) face(n < apex ? 0 : 1, 3 + n, 2 + n);
  }
  return out;
}

/** Closes a tile's ground in place. Each face gets the cover (ground-cover.ts) of the verge it belongs to. */
export function closeVergeEnds(ground: { mesh: SurfaceMesh; uvs: readonly number[] }, paved: readonly IndexedSurface[]): void {
  const { mesh } = ground, ends = vergeEnds({ positions: mesh.positions, indices: mesh.indices, uvs: ground.uvs }, paved); if (!ends.indices.length) return;
  const join = <T extends Float32Array | Uint32Array>(into: T, a: ArrayLike<number>, b: ArrayLike<number>): T => { into.set(a); into.set(b, a.length); return into; };
  const cover = mesh.groundCover && Object.fromEntries(Object.entries(mesh.groundCover).map(([key, list]) => {
    // The groups keep the surface's order.
    const wanted = new Set(ends.of), has = new Set<number>(); let k = 0;
    for (let t = 0; t * 3 < mesh.indices.length && k < list.length; t++) if ([0, 1, 2].every(n => list[k + n] === mesh.indices[t * 3 + n])) { if (wanted.has(t)) has.add(t); k += 3; }
    return [key, [...list, ...ends.of.flatMap((t, f) => has.has(t) ? ends.indices.slice(f * 3, f * 3 + 3) : [])]];
  }));
  ground.mesh = { ...mesh, positions: join(new Float32Array(mesh.positions.length + ends.positions.length), mesh.positions, ends.positions), indices: join(new Uint32Array(mesh.indices.length + ends.indices.length), mesh.indices, ends.indices), ...(cover ? { groundCover: cover } : {}) };
  ground.uvs = [...ground.uvs, ...ends.uvs];
}

import type { SurfaceMesh } from '../render/world';

/**
 * Takes needless points out of a ground surface. The ground is made of square cells, 4 m at every pavement's edge,
 * so a slope that is one plane is still hundreds of triangles, drawn at every level and tested by every wheel. Here a
 * point is drawn into a neighbour wherever the ground stays within `heightM` of where it was.
 *
 * Points on the surface's outline and on a line between two kinds of ground stay, so the surface still closes
 * against the tiles beside it, against portals and against its own other covers.
 */
export interface ThinnedGround {
  /** The points that are left, by their number in the surface it was made from. */
  points: Uint32Array;
  indices: Uint32Array;
  /** Kind of each triangle that is left. */
  kinds: Uint8Array;
}

/** Most that the surface may move up or down (m): beside pavement, where the cells are 4 m, in the cells round that, and on the hillside. */
const NEAR = { withinM: 4.1, heightM: .04 }, ROUND = { withinM: 8.1, heightM: .25 }, HILLSIDE_M = .5;
/** Longest side of a merged triangle and the sine of its sharpest corner. */
const LONGEST_M = 96, SHARPEST = .1, PASSES = 8;

export function thinGround(positions: ArrayLike<number>, indices: ArrayLike<number>, kinds: ArrayLike<number>, heightM: (vertex: number, shortestSideM: number) => number, keep?: (vertex: number) => boolean): ThinnedGround {
  const n = positions.length / 3, faces = indices.length / 3, tri = Uint32Array.from(indices), alive = new Uint8Array(faces).fill(1);
  const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  for (let v = 0; v < n; v++) { X[v] = positions[v * 3]!; Y[v] = positions[v * 3 + 1]!; Z[v] = positions[v * 3 + 2]!; }
  // The triangles round each point, in one array; a point that takes over another's gets a list of its own.
  const start = new Uint32Array(n + 1); for (let i = 0; i < tri.length; i++) start[tri[i]! + 1]!++;
  for (let v = 0; v < n; v++) start[v + 1]! += start[v]!;
  const at = start.slice(), pool = new Uint32Array(tri.length); for (let i = 0; i < tri.length; i++) pool[at[tri[i]!]!++] = (i / 3) | 0;
  const own: Array<number[] | undefined> = new Array(n), stays = new Uint8Array(n), moved = new Float32Array(n), mark = new Int32Array(n).fill(-1), times = new Uint8Array(n);
  const facesOf = (v: number): number[] => own[v] ??= Array.from(pool.subarray(start[v]!, start[v + 1]!));
  const ring: number[] = [], fan: number[] = [];
  /** Collects the points round `v`; false where it lies on an outline, a line between kinds or a pinch. */
  const encloses = (v: number, list: readonly number[]): boolean => {
    ring.length = 0; const kind = kinds[list[0]!]!;
    for (const f of list) {
      if (kinds[f] !== kind) return false;
      for (let c = f * 3; c < f * 3 + 3; c++) { const w = tri[c]!; if (w === v) continue; if (mark[w] !== v) { mark[w] = v; times[w] = 1; ring.push(w); } else times[w]!++; }
    }
    return ring.length === list.length && ring.every(w => times[w] === 2);
  };
  /** Fills `fan` with the triangles there would be with `v` drawn into `u`; false if one would turn over or be a sliver. */
  const drawnInto = (v: number, u: number, list: readonly number[]): boolean => {
    fan.length = 0;
    for (const f of list) {
      let a = tri[f * 3]!, b = tri[f * 3 + 1]!, c = tri[f * 3 + 2]!; if (a === u || b === u || c === u) continue;
      const before = (X[b]! - X[a]!) * (Z[c]! - Z[a]!) - (Z[b]! - Z[a]!) * (X[c]! - X[a]!);
      if (a === v) a = u; else if (b === v) b = u; else c = u;
      const abx = X[b]! - X[a]!, abz = Z[b]! - Z[a]!, acx = X[c]! - X[a]!, acz = Z[c]! - Z[a]!, area = abx * acz - abz * acx;
      const ab = abx * abx + abz * abz, ac = acx * acx + acz * acz, bc = (acx - abx) ** 2 + (acz - abz) ** 2, low = Math.min(ab, ac, bc), high = Math.max(ab, ac, bc);
      if (before * area <= 0 || high > LONGEST_M * LONGEST_M || area * area < SHARPEST * SHARPEST * high * (ab + ac + bc - high - low)) return false;
      fan.push(a, b, c);
    }
    return fan.length > 0;
  };
  /** Height of the fan at a place, or NaN outside it. */
  const fanAt = (x: number, z: number): number => {
    for (let i = 0; i < fan.length; i += 3) {
      const a = fan[i]!, b = fan[i + 1]!, c = fan[i + 2]!, abx = X[b]! - X[a]!, abz = Z[b]! - Z[a]!, acx = X[c]! - X[a]!, acz = Z[c]! - Z[a]!, area = abx * acz - abz * acx, px = x - X[a]!, pz = z - Z[a]!;
      const s = (px * acz - pz * acx) / area, t = (abx * pz - abz * px) / area;
      if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) return Y[a]! + (Y[b]! - Y[a]!) * s + (Y[c]! - Y[a]!) * t;
    }
    return NaN;
  };
  const allowed = new Float32Array(n), side = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < tri.length; i += 3) for (let c = 0; c < 3; c++) { const v = tri[i + c]!, w = tri[i + (c + 1) % 3]!, d = Math.hypot(X[v]! - X[w]!, Z[v]! - Z[w]!); if (d < side[v]!) side[v] = d; if (d < side[w]!) side[w] = d; }
  for (let v = 0; v < n; v++) allowed[v] = heightM(v, side[v]!);
  if (keep) for (let v = 0; v < n; v++) if (keep(v)) stays[v] = 1;
  for (let pass = 0, gone = n; pass < PASSES && gone > n * .01; pass++) {
    gone = 0;
    for (let v = 0; v < n; v++) {
      if (stays[v]) continue;
      const list = facesOf(v); if (!list.length || !encloses(v, list)) { stays[v] = 1; continue; }
      const most = allowed[v]! - moved[v]!; if (most <= 0) continue;
      let into = -1, least = Infinity, shift = 0;
      for (const u of ring) {
        if (!drawnInto(v, u, list)) continue;
        // How far the new faces lie from the old ones at the point itself and halfway along each line that led to it.
        let off = Math.abs(fanAt(X[v]!, Z[v]!) - Y[v]!);
        for (const w of ring) { if (!(off <= most)) break; off = Math.max(off, Math.abs(fanAt((X[v]! + X[w]!) / 2, (Z[v]! + Z[w]!) / 2) - (Y[v]! + Y[w]!) / 2)); }
        if (!(off <= most)) continue;
        const cost = off + Math.hypot(X[u]! - X[v]!, Z[u]! - Z[v]!) * .002; if (cost < least) { least = cost; into = u; shift = off; }
      }
      if (into < 0) continue;
      const taken = facesOf(into);
      for (const f of list) {
        const a = f * 3; if (tri[a] === into || tri[a + 1] === into || tri[a + 2] === into) { alive[f] = 0; continue; }
        if (tri[a] === v) tri[a] = into; else if (tri[a + 1] === v) tri[a + 1] = into; else tri[a + 2] = into;
        taken.push(f);
      }
      for (const w of ring) { const l = facesOf(w); let k = 0; for (const f of l) if (alive[f]) l[k++] = f; l.length = k; moved[w] = Math.max(moved[w]!, moved[v]! + shift); }
      own[v] = []; stays[v] = 1; gone++;
    }
  }
  const renamed = new Int32Array(n).fill(-1), points: number[] = [], out: number[] = [], left: number[] = [];
  for (let f = 0; f < faces; f++) if (alive[f]) {
    for (let c = f * 3; c < f * 3 + 3; c++) { const v = tri[c]!; if (renamed[v]! < 0) { renamed[v] = points.length; points.push(v); } out.push(renamed[v]!); }
    left.push(kinds[f]!);
  }
  return { points: Uint32Array.from(points), indices: Uint32Array.from(out), kinds: Uint8Array.from(left) };
}

/** Thins a tile's ground with its kinds of cover (ground-cover.ts); every line between two of them stays where it is. */
export function thinTileGround(ground: { mesh: SurfaceMesh; uvs: readonly number[] }): void {
  const { mesh } = ground, { positions, indices } = mesh, groups = mesh.groundCover ?? {}, keys = Object.keys(groups), faces = indices.length / 3;
  // A triangle can be in two groups: hillside on top of the near ground. The groups keep the surface's order.
  const next = keys.map(() => 0), sets = new Map<number, number>(), members: string[][] = [], kinds = new Uint8Array(faces);
  for (let f = 0; f < faces; f++) {
    const a = indices[f * 3]!, b = indices[f * 3 + 1]!, c = indices[f * 3 + 2]!; let set = 0;
    keys.forEach((key, k) => { const list = groups[key]!, i = next[k]!; if (list[i] === a && list[i + 1] === b && list[i + 2] === c) { next[k] = i + 3; set += 2 ** k; } });
    let kind = sets.get(set); if (kind === undefined) { sets.set(set, kind = members.length); members.push(keys.filter((_, k) => Math.floor(set / 2 ** k) % 2 === 1)); }
    kinds[f] = kind;
  }
  if (members.length > 255 || keys.some((key, k) => next[k] !== groups[key]!.length)) return;
  const thin = thinGround(positions, indices, kinds, (_, sideM) => sideM < NEAR.withinM ? NEAR.heightM : sideM < ROUND.withinM ? ROUND.heightM : HILLSIDE_M);
  const placed = new Float32Array(thin.points.length * 3), uvs: number[] = new Array(ground.uvs.length ? thin.points.length * 2 : 0), cover: Record<string, number[]> = {};
  thin.points.forEach((v, i) => { for (let k = 0; k < 3; k++) placed[i * 3 + k] = positions[v * 3 + k]!; if (uvs.length) { uvs[i * 2] = ground.uvs[v * 2]!; uvs[i * 2 + 1] = ground.uvs[v * 2 + 1]!; } });
  thin.kinds.forEach((kind, f) => { for (const key of members[kind]!) (cover[key] ??= []).push(thin.indices[f * 3]!, thin.indices[f * 3 + 1]!, thin.indices[f * 3 + 2]!); });
  ground.mesh = { ...mesh, positions: placed, indices: thin.indices, ...(mesh.groundCover ? { groundCover: cover } : {}) }; ground.uvs = uvs;
}

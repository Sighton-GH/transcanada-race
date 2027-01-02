/**
 * The natural land of a tile: the package's own terrain where it has any, a neighbouring tile's
 * package terrain beyond that, and in between and outside (inside tight bends the package's
 * cross-sections are cut short, and beyond them it has none) the height of the nearest package
 * ground, easing onto the section's coarse elevation grid. Small relief is laid over it, because a
 * 30 m elevation model drawn as it is gives large flat facets that no real field or slope has.
 */
export interface NaturalMesh { positions: ArrayLike<number>; indices: ArrayLike<number>; anchor: Readonly<{ x: number; y: number; z: number }> }

const key = (i: number, j: number) => (i + 65536) * 131072 + j + 65536;

/** Height of a triangle mesh at a point, from a plain grid of buckets. */
export class MeshHeights {
  private readonly cells = new Map<number, number[]>();
  constructor(private readonly mesh: NaturalMesh, private readonly size = 48) {
    const p = mesh.positions, n = mesh.indices;
    for (let t = 0; t + 2 < n.length; t += 3) {
      const a = n[t]! * 3, b = n[t + 1]! * 3, c = n[t + 2]! * 3;
      const x0 = Math.min(p[a]!, p[b]!, p[c]!), x1 = Math.max(p[a]!, p[b]!, p[c]!), z0 = Math.min(p[a + 2]!, p[b + 2]!, p[c + 2]!), z1 = Math.max(p[a + 2]!, p[b + 2]!, p[c + 2]!);
      const i1 = Math.floor(x1 / size), j1 = Math.floor(z1 / size), wide = i1 - Math.floor(x0 / size) > 1 && j1 - Math.floor(z0 / size) > 1;
      for (let i = Math.floor(x0 / size); i <= i1; i++) for (let j = Math.floor(z0 / size); j <= j1; j++) {
        // A long sliver lies in few of the cells its box covers.
        if (wide && !crosses(p, a, b, c, i * size, j * size, size)) continue;
        const k = key(i, j), list = this.cells.get(k);
        if (list) list.push(t); else this.cells.set(k, [t]);
      }
    }
  }
  /** Height in the mesh's frame, or undefined where the mesh has no triangle. */
  at(wx: number, wz: number, coarseSurvey?: (x:number,z:number,base:number)=>number): number | undefined {
    const x = wx - this.mesh.anchor.x, z = wz - this.mesh.anchor.z, list = this.cells.get(key(Math.floor(x / this.size), Math.floor(z / this.size)));
    if (!list) return undefined;
    const p = this.mesh.positions, n = this.mesh.indices;
    let best: number | undefined, bestTriangle = -1;
    for (const t of list) {
      const a = n[t]! * 3, b = n[t + 1]! * 3, c = n[t + 2]! * 3;
      const x1 = p[a]! - x, z1 = p[a + 2]! - z, x2 = p[b]! - x, z2 = p[b + 2]! - z, x3 = p[c]! - x, z3 = p[c + 2]! - z;
      const det = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((z2 - z3) * -x3 + (x3 - x2) * -z3) / det, v = ((z3 - z1) * -x3 + (x1 - x3) * -z3) / det, w = 1 - u - v;
      if (u < -1e-5 || v < -1e-5 || w < -1e-5) continue;
      const y = u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]! + this.mesh.anchor.y;
      if (best === undefined || y > best) {best = y;bestTriangle=t;}
    }
    // The far raw strip can have triangles hundreds of metres long. A
    // source-specific higher-resolution survey may correct only those faces.
    if(best!==undefined&&coarseSurvey&&bestTriangle>=0){
      const corrected=coarseSurvey(wx,wz,best);
      if(corrected===best)return best;
      const a=n[bestTriangle]!*3,b=n[bestTriangle+1]!*3,c=n[bestTriangle+2]!*3;
      const length=(i:number,j:number)=>Math.hypot(p[i]!-p[j]!,p[i+2]!-p[j+2]!);
      if(Math.max(length(a,b),length(b,c),length(c,a))>120)return corrected;
    }
    return best;
  }
}
function crosses(p: ArrayLike<number>, a: number, b: number, c: number, x: number, z: number, s: number): boolean {
  // Separating axes: each edge of the triangle against the square.
  for (const [q, r, o] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
    const ex = p[r]! - p[q]!, ez = p[r + 2]! - p[q + 2]!, side = Math.sign((p[o]! - p[q]!) * -ez + (p[o + 2]! - p[q + 2]!) * ex) || 1;
    const nx = -ez * side, nz = ex * side;
    // The corner of the square farthest along the inward normal.
    if (((nx > 0 ? x + s : x) - p[q]!) * nx + ((nz > 0 ? z + s : z) - p[q + 2]!) * nz < 0) return false;
  }
  return true;
}

const hash = (i: number, j: number) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth value noise in 0..1 with features about `size` metres across, fixed to the place. */
export function reliefNoise(x: number, z: number, size: number): number {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
  return (hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t;
}
const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/** Distance from the package's ground over which the fill eases onto the coarse elevation grid. */
const BLEND_M = 260;
const PIECE_M = 30, EDGE_CELL_M = 60, SEARCH_M = 480;

export class NaturalGround {
  private readonly edges = new Map<number, number[]>();
  private readonly pieces: number[] = [];
  constructor(private readonly own: MeshHeights, mesh: NaturalMesh, private readonly neighbours: readonly MeshHeights[], private readonly coarse?: (x: number, z: number) => number | undefined, private readonly addedSurvey?: (x: number, z: number, base: number) => number, private readonly coarseSurvey?: (x:number,z:number,base:number)=>number) {
    // Open edges of the package's ground, in pieces of at most PIECE_M.
    const n = mesh.indices, p = mesh.positions, count = new Map<number, number>(), pair = 4194304;
    for (let t = 0; t + 2 < n.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = n[t + k]!, b = n[t + (k + 1) % 3]!, e = a < b ? a * pair + b : b * pair + a;
      count.set(e, (count.get(e) ?? 0) + 1);
    }
    for (const [e, uses] of count) {
      if (uses !== 1) continue;
      const a = Math.floor(e / pair) * 3, b = e % pair * 3, ax = p[a]! + mesh.anchor.x, ay = p[a + 1]! + mesh.anchor.y, az = p[a + 2]! + mesh.anchor.z;
      const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!, parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / PIECE_M));
      for (let k = 0; k < parts; k++) {
        const s = k / parts, u = (k + 1) / parts, at = this.pieces.push(ax + dx * s, ay + dy * s, az + dz * s, ax + dx * u, ay + dy * u, az + dz * u) - 6;
        const c = key(Math.floor((ax + dx * (s + u) / 2) / EDGE_CELL_M), Math.floor((az + dz * (s + u) / 2) / EDGE_CELL_M)), list = this.edges.get(c);
        if (list) list.push(at); else this.edges.set(c, [at]);
      }
    }
  }
  /** Height of the land without any road, and how far the point lies from surveyed ground.
   * A bounded additional native survey may correct the fallback after the
   * edge blend; it must not override an existing detailed terrain triangle. */
  at(x: number, z: number): { height: number; fromSurvey: number } | undefined {
    let y = this.own.at(x, z, this.coarseSurvey);
    for (const other of this.neighbours) { if (y !== undefined) break; y = other.at(x, z, this.coarseSurvey); }
    if (y !== undefined) return { height: y - relief(x, z), fromSurvey: 0 };
    const edge = this.edgeHeight(x, z), far = this.coarse?.(x, z), grid = far !== undefined && Number.isFinite(far) ? far : undefined;
    if (!edge) return grid === undefined ? undefined : { height: (this.addedSurvey?.(x, z, grid) ?? grid) - relief(x, z), fromSurvey: SEARCH_M };
    let height = edge.height;
    if (grid !== undefined) height += (grid - height) * smooth(edge.distance / BLEND_M);
    // Without a survey the land would run on level: give it rolling relief that grows with the distance.
    else height += (reliefNoise(x, z, 170) - .5) * 16 * smooth(edge.distance / 320);
    return { height: (this.addedSurvey?.(x, z, height) ?? height) - relief(x, z), fromSurvey: edge.distance };
  }
  private edgeHeight(x: number, z: number): { height: number; distance: number } | undefined {
    const ci = Math.floor(x / EDGE_CELL_M), cj = Math.floor(z / EDGE_CELL_M), p = this.pieces, reach = Math.ceil(SEARCH_M / EDGE_CELL_M);
    let nearest = Infinity, at = 0, sum = 0, weight = 0, last = reach;
    for (let r = 0; r <= last; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j += Math.abs(i) === r ? 1 : 2 * r || 1) {
        for (const s of this.edges.get(key(ci + i, cj + j)) ?? []) {
          const dx = p[s + 3]! - p[s]!, dz = p[s + 5]! - p[s + 2]!, t = Math.max(0, Math.min(1, ((x - p[s]!) * dx + (z - p[s + 2]!) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(x - p[s]! - dx * t, z - p[s + 2]! - dz * t), h = p[s + 1]! + (p[s + 4]! - p[s + 1]!) * t, w = 1 / (d * d * d + 1);
          if (d < nearest) { nearest = d; at = h; }
          sum += w * h; weight += w;
        }
      }
      // Two more rings once something is found, so the nearest pieces are really in.
      if (weight && last === reach) last = Math.min(reach, r + 2);
    }
    if (!weight) return undefined;
    return { height: at + (sum / weight - at) * smooth(nearest / 60), distance: nearest };
  }
}
/** Small relief, always downward, so land never rises through a water surface it lay under. */
function relief(x: number, z: number): number { return reliefNoise(x, z, 88) * .9 + reliefNoise(x + 500, z - 300, 27) * .4; }

import type { IndexedSurface } from '../world/surface-sampler';

/**
 * Lays road paint on the pavement triangles it belongs to.
 *
 * A streamed road tile is a two-vertex-per-row strip with its own crossfall at every
 * row, so each 12 m pavement quad is twisted and folds along its diagonal. A paint
 * strip that only touches the pavement at the rows follows the straight chord between
 * them, and in a twisted quad that chord runs up to ~7 cm below the folded surface:
 * the 1.5 cm lift was not enough, and the "solid" lines showed as short pieces with
 * gaps. Here every paint segment is cut where it crosses a pavement triangle edge and
 * each vertex takes the exact pavement height, so the paint follows the pavement
 * plane by plane and stays MARKING_LIFT_M above it everywhere.
 */
export class MarkingDrape {
  /** Pavement triangles as [ax, ay, az, bx, by, bz, cx, cy, cz], and unique pavement edges as [ax, az, bx, bz]. */
  private readonly triangles: number[] = [];
  private readonly edges: number[] = [];
  private readonly triangleCells = new Map<number, number[]>();
  private readonly edgeCells = new Map<number, number[]>();
  /** The search that last looked at each edge: one lies in several cells. */
  private readonly lookedAt: Int32Array;
  private look = 0;

  /** `withinM`: paint only lands on pavement this close to its own height, so a ramp's lines under a bridge stay on the ramp. */
  constructor(surfaces: readonly IndexedSurface[], private readonly cellSizeM = 16, private readonly withinM = Infinity) {
    const add = (cells: Map<number, number[]>, id: number, x0: number, x1: number, z0: number, z1: number) => {
      const lastX = Math.floor(x1 / cellSizeM), lastZ = Math.floor(z1 / cellSizeM);
      for (let cx = Math.floor(x0 / cellSizeM); cx <= lastX; cx++) for (let cz = Math.floor(z0 / cellSizeM); cz <= lastZ; cz++) {
        const key = cellKey(cx, cz), list = cells.get(key);
        if (list) list.push(id); else cells.set(key, [id]);
      }
    };
    for (const { positions: p, indices } of surfaces) {
      const count = p.length / 3, seen = new Set<number>();
      if (p.length % 3 || indices.length % 3) throw new Error('Invalid indexed surface');
      for (let t = 0; t < indices.length; t += 3) {
        const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!] as const;
        for (const v of corners) {
          if (!Number.isInteger(v) || v < 0 || v >= count) throw new Error('Invalid surface triangle index');
          if (!Number.isFinite(p[v * 3]) || !Number.isFinite(p[v * 3 + 1]) || !Number.isFinite(p[v * 3 + 2])) throw new Error('Nonfinite surface coordinate');
        }
        const [a, b, c] = corners, id = this.triangles.length / 9;
        const ax = p[a * 3]!, az = p[a * 3 + 2]!, bx = p[b * 3]!, bz = p[b * 3 + 2]!, cx = p[c * 3]!, cz = p[c * 3 + 2]!;
        this.triangles.push(ax, p[a * 3 + 1]!, az, bx, p[b * 3 + 1]!, bz, cx, p[c * 3 + 1]!, cz);
        // Straight-up walls (the sides of a deck) have no height to give, only edges.
        if (Math.abs((bz - cz) * (ax - cx) + (cx - bx) * (az - cz)) >= 1e-10)
          add(this.triangleCells, id, Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz));
        for (let side = 0; side < 3; side++) {
          const i = corners[side]!, j = corners[(side + 1) % 3]!, key = i < j ? i * count + j : j * count + i;
          if (seen.has(key)) continue;
          seen.add(key);
          const ex = p[i * 3]!, ez = p[i * 3 + 2]!, fx = p[j * 3]!, fz = p[j * 3 + 2]!, edge = this.edges.length / 4;
          this.edges.push(ex, ez, fx, fz);
          add(this.edgeCells, edge, Math.min(ex, fx), Math.max(ex, fx), Math.min(ez, fz), Math.max(ez, fz));
        }
      }
    }
    this.lookedAt = new Int32Array(this.edges.length / 4);
  }

  /** Parameters t in (0, 1) where the segment a→b crosses a pavement triangle edge (xz plane). */
  crossings(ax: number, az: number, bx: number, bz: number): number[] {
    const out: number[] = [], size = this.cellSizeM, { edges, lookedAt } = this, look = ++this.look;
    const dx = bx - ax, dz = bz - az, x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
    const lastX = Math.floor(x1 / size), lastZ = Math.floor(z1 / size);
    for (let cx = Math.floor(x0 / size); cx <= lastX; cx++) {
      for (let cz = Math.floor(z0 / size); cz <= lastZ; cz++) {
        const ids = this.edgeCells.get(cellKey(cx, cz));
        if (!ids) continue;
        for (const id of ids) {
          if (lookedAt[id] === look) continue;
          lookedAt[id] = look;
          const e = id * 4, px = edges[e]!, pz = edges[e + 1]!, qx1 = edges[e + 2]!, qz1 = edges[e + 3]!;
          // Edges wholly beside the segment (by more than the tolerance below) cannot cross it.
          if ((px < x0 - NEAR_M && qx1 < x0 - NEAR_M) || (px > x1 + NEAR_M && qx1 > x1 + NEAR_M) || (pz < z0 - NEAR_M && qz1 < z0 - NEAR_M) || (pz > z1 + NEAR_M && qz1 > z1 + NEAR_M)) continue;
          const ex = qx1 - px, ez = qz1 - pz, denominator = dx * ez - dz * ex;
          if (Math.abs(denominator) < 1e-12) continue;
          const qx = px - ax, qz = pz - az;
          const t = (qx * ez - qz * ex) / denominator, u = (qx * dz - qz * dx) / denominator;
          if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) out.push(t);
        }
      }
    }
    return out;
  }

  /** The highest pavement at (x, z) between two heights: sets `topM` and returns its triangle, or -1 off the pavement. */
  private topM = 0;
  private top(x: number, z: number, low = -Infinity, high = Infinity): number {
    const ids = this.triangleCells.get(cellKey(Math.floor(x / this.cellSizeM), Math.floor(z / this.cellSizeM))), p = this.triangles;
    let found = -1, top = 0;
    if (ids) for (const id of ids) {
      const a = id * 9, cx = p[a + 6]!, cz = p[a + 8]!, abx = p[a]! - cx, bcz = p[a + 5]! - cz, cbx = cx - p[a + 3]!, acz = p[a + 2]! - cz;
      const denominator = bcz * abx + cbx * acz, px = x - cx, pz = z - cz;
      const u = (bcz * px + cbx * pz) / denominator;
      if (u < -1e-7) continue;
      const v = ((cz - p[a + 2]!) * px + abx * pz) / denominator, w = 1 - u - v;
      if (v < -1e-7 || w < -1e-7) continue;
      const height = u * p[a + 1]! + v * p[a + 4]! + w * p[a + 7]!;
      if (height >= low && height <= high && (found < 0 || height > top)) { found = id; top = height; }
    }
    this.topM = top;
    return found;
  }

  /** True where (x, z) lies on this pavement. */
  covers(x: number, z: number): boolean { return this.top(x, z) >= 0; }

  /** Pavement height under (x, z). A paint vertex cut at the pavement's own end (a tile
   * join) or at its paved edge can lie a few millimetres off the triangles in float
   * rounding, so then look for the nearest pavement within 25 cm, first towards
   * (towardX, towardZ) and then all round, and extend the plane of that triangle back to
   * the vertex. Undefined when no pavement is that close. */
  height(x: number, z: number, towardX = x, towardZ = z, near = 0): number | undefined {
    const low = near - this.withinM, high = near + this.withinM;
    if (this.top(x, z, low, high) >= 0) return this.topM;
    const length = Math.hypot(towardX - x, towardZ - z);
    const directions: Array<[number, number]> = length > 0 ? [[(towardX - x) / length, (towardZ - z) / length]] : [];
    for (let k = 0; k < 8; k++) directions.push([Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
    for (const step of [.002, .005, .01, .03, .1, .25]) {
      for (const [dx, dz] of directions) {
        const px = x + dx * step, pz = z + dz * step, hit = this.top(px, pz, low, high);
        if (hit < 0) continue;
        const p = this.triangles, t = hit * 9, height = this.topM;
        const ax = p[t + 3]! - p[t]!, ay = p[t + 4]! - p[t + 1]!, az = p[t + 5]! - p[t + 2]!, bx = p[t + 6]! - p[t]!, by = p[t + 7]! - p[t + 1]!, bz = p[t + 8]! - p[t + 2]!;
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        if (!(Math.abs(ny / Math.hypot(nx, ny, nz)) > .2)) continue;
        return height - (nx * (x - px) + nz * (z - pz)) / ny;
      }
    }
    return undefined;
  }
}

/** Slack when an edge is passed over for lying beside a segment. */
const NEAR_M = .001;
const cellKey = (cx: number, cz: number): number => (cx + 1_048_576) * 2_097_152 + cz + 1_048_576;

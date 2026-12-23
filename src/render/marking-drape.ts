import { SurfaceSampler, type IndexedSurface } from '../world/surface-sampler';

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
  private readonly sampler: SurfaceSampler;
  /** Unique pavement edges as [ax, az, bx, bz]. */
  private readonly edges: number[] = [];
  private readonly cells = new Map<string, number[]>();

  /** `withinM`: paint only lands on pavement this close to its own height, so a ramp's lines under a bridge stay on the ramp. */
  constructor(surfaces: readonly IndexedSurface[], private readonly cellSizeM = 16, private readonly withinM = Infinity) {
    this.sampler = new SurfaceSampler(surfaces, 64);
    const seen = new Set<string>();
    surfaces.forEach((surface, s) => {
      const p = surface.positions, idx = surface.indices;
      for (let t = 0; t + 2 < idx.length; t += 3) {
        for (const [i, j] of [[idx[t]!, idx[t + 1]!], [idx[t + 1]!, idx[t + 2]!], [idx[t + 2]!, idx[t]!]] as const) {
          const key = i < j ? `${s}:${i}:${j}` : `${s}:${j}:${i}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const ax = p[i * 3]!, az = p[i * 3 + 2]!, bx = p[j * 3]!, bz = p[j * 3 + 2]!;
          if (![ax, az, bx, bz].every(Number.isFinite)) continue;
          const id = this.edges.length / 4;
          this.edges.push(ax, az, bx, bz);
          for (let cx = Math.floor(Math.min(ax, bx) / cellSizeM); cx <= Math.floor(Math.max(ax, bx) / cellSizeM); cx++) {
            for (let cz = Math.floor(Math.min(az, bz) / cellSizeM); cz <= Math.floor(Math.max(az, bz) / cellSizeM); cz++) {
              const cell = `${cx},${cz}`, list = this.cells.get(cell);
              if (list) list.push(id); else this.cells.set(cell, [id]);
            }
          }
        }
      }
    });
  }

  /** Parameters t in (0, 1) where the segment a→b crosses a pavement triangle edge (xz plane). */
  crossings(ax: number, az: number, bx: number, bz: number): number[] {
    const out: number[] = [], tested = new Set<number>(), size = this.cellSizeM;
    const dx = bx - ax, dz = bz - az;
    for (let cx = Math.floor(Math.min(ax, bx) / size); cx <= Math.floor(Math.max(ax, bx) / size); cx++) {
      for (let cz = Math.floor(Math.min(az, bz) / size); cz <= Math.floor(Math.max(az, bz) / size); cz++) {
        for (const id of this.cells.get(`${cx},${cz}`) ?? []) {
          if (tested.has(id)) continue;
          tested.add(id);
          const e = id * 4, px = this.edges[e]!, pz = this.edges[e + 1]!, ex = this.edges[e + 2]! - px, ez = this.edges[e + 3]! - pz;
          const denominator = dx * ez - dz * ex;
          if (Math.abs(denominator) < 1e-12) continue;
          const qx = px - ax, qz = pz - az;
          const t = (qx * ez - qz * ex) / denominator, u = (qx * dz - qz * dx) / denominator;
          if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) out.push(t);
        }
      }
    }
    return out;
  }

  /** True where (x, z) lies on this pavement. */
  covers(x: number, z: number): boolean { return this.sampler.sampleHeight(x, z) !== undefined; }

  /** Pavement height under (x, z). A paint vertex cut at the pavement's own end (a tile
   * join) or at its paved edge can lie a few millimetres off the triangles in float
   * rounding, so then look for the nearest pavement within 25 cm, first towards
   * (towardX, towardZ) and then all round, and extend the plane of that triangle back to
   * the vertex. Undefined when no pavement is that close. */
  height(x: number, z: number, towardX = x, towardZ = z, near = 0): number | undefined {
    const low = near - this.withinM, high = near + this.withinM, exact = this.sampler.sample(x, z, low, high)?.height;
    if (exact !== undefined) return exact;
    const length = Math.hypot(towardX - x, towardZ - z);
    const directions: Array<[number, number]> = length > 0 ? [[(towardX - x) / length, (towardZ - z) / length]] : [];
    for (let k = 0; k < 8; k++) directions.push([Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
    for (const step of [.002, .005, .01, .03, .1, .25]) {
      for (const [dx, dz] of directions) {
        const px = x + dx * step, pz = z + dz * step, hit = this.sampler.sample(px, pz, low, high);
        if (!hit || !(Math.abs(hit.normal.y) > .2)) continue;
        return hit.height - (hit.normal.x * (x - px) + hit.normal.z * (z - pz)) / hit.normal.y;
      }
    }
    return undefined;
  }
}

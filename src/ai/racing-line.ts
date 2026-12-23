/**
 * Watch mode's racing line (G08 Controls, G06 Physics): the smoothest path inside the road's edges, as a fast driver
 * takes a bend from the outside, across the inside at the apex and back out. Lane markings are ignored; only the
 * road edges (less the car's half width and a margin) bound it. Each point's lateral offset (positive right of the
 * route centreline) is chosen to minimise the summed squared curvature of the path, the classic minimum-curvature
 * line, which is close to the fastest line on long highway bends.
 *
 * The line is solved lazily in chunks along the route (coarse to fine, projected Gauss-Seidel) and cached as offsets
 * and curvatures per chainage, so it survives a floating-origin rebase and costs nothing on straights already solved.
 */
import type { WorldRoute } from '../world/route';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export interface RacingLineOptions {
  /** Lateral range (positive right) the car's centre may use at a chainage, given the road width there. */
  limits: (chainageM: number, widthM: number) => readonly [number, number];
  /** Point spacing of the finest solve, metres (default 8). */
  spacingM?: number;
  /** Chunk length and the overlap solved on each side of it (defaults 2400 and 700 m). */
  chunkM?: number; overlapM?: number;
}

interface Chunk { fromM: number; spacingM: number; offsets: Float64Array; curvatures: Float64Array; lows: Float64Array; highs: Float64Array }

/** Signed curvature of three points, positive where the heading increases (a right-hand turn in route terms). */
function curvature3(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  const ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz;
  const cross = ux * vz - uz * vx, scale = Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(ux + vx, uz + vz);
  return scale > 1e-9 ? -2 * cross / scale : 0;
}

/** One sweep: moves each point to where the squared second difference of the path is least, given its neighbours. */
function sweep(n: number, cx: Float64Array, cz: Float64Array, nx: Float64Array, nz: Float64Array, px: Float64Array, pz: Float64Array, lows: Float64Array, highs: Float64Array, offsets: Float64Array): void {
  for (let i = 2; i < n - 2; i++) {
    const tx = (4 * (px[i - 1]! + px[i + 1]!) - px[i - 2]! - px[i + 2]!) / 6, tz = (4 * (pz[i - 1]! + pz[i + 1]!) - pz[i - 2]! - pz[i + 2]!) / 6;
    const o = clamp((tx - cx[i]!) * nx[i]! + (tz - cz[i]!) * nz[i]!, lows[i]!, highs[i]!);
    offsets[i] = o; px[i] = cx[i]! + nx[i]! * o; pz[i] = cz[i]! + nz[i]! * o;
  }
}

/** Solved chunks kept: about 15 KB each, enough for the car's own and one or two for each rival. */
const MAX_CHUNKS = 40;

export class RacingLine {
  /** Solved chunks, least recently used first. */
  private readonly chunks = new Map<number, Chunk>();
  private lastIndex = -1;
  private last: Chunk | null = null;
  private readonly spacingM: number;
  private readonly chunkM: number;
  private readonly overlapM: number;
  constructor(private readonly route: WorldRoute, private readonly options: RacingLineOptions) {
    this.spacingM = options.spacingM ?? 8; this.chunkM = options.chunkM ?? 2400; this.overlapM = options.overlapM ?? 700;
  }
  /** Chunks solved so far (for tests and diagnostics). */
  get solvedChunks(): number { return this.chunks.size; }

  /** Lateral offset of the line, positive right. */
  offsetAt(chainageM: number): number { return this.blend(chainageM, c => c.offsets); }
  /** Signed curvature of the line (1/m), positive where it turns right. */
  curvatureAt(chainageM: number): number { return this.blend(chainageM, c => c.curvatures); }
  /** The lateral range the line was solved within. */
  limitsAt(chainageM: number): [number, number] { return [this.blend(chainageM, c => c.lows), this.blend(chainageM, c => c.highs)]; }

  private blend(chainageM: number, field: (chunk: Chunk) => Float64Array): number {
    const s = clamp(chainageM, 0, this.route.length), index = Math.min(Math.floor(s / this.chunkM), Math.max(0, Math.ceil(this.route.length / this.chunkM) - 1));
    const value = this.read(this.chunk(index), s, field);
    // Across the last 200 m of a chunk, fade into the next one so the two solves meet without a step.
    const into = s - (index + 1) * this.chunkM + 200;
    if (into <= 0 || (index + 1) * this.chunkM >= this.route.length) return value;
    const next = this.read(this.chunk(index + 1), s, field), t = into / 200;
    return value + (next - value) * t * t * (3 - 2 * t);
  }
  private read(chunk: Chunk, s: number, field: (chunk: Chunk) => Float64Array): number {
    const values = field(chunk), f = clamp((s - chunk.fromM) / chunk.spacingM, 0, values.length - 1), i = Math.min(values.length - 2, Math.floor(f)), t = f - i;
    return values.length < 2 ? values[0] ?? 0 : values[i]! + (values[i + 1]! - values[i]!) * t;
  }
  private chunk(index: number): Chunk {
    if (index === this.lastIndex) return this.last!;
    let chunk = this.chunks.get(index);
    if (chunk) this.chunks.delete(index);
    else chunk = this.solve(Math.max(0, index * this.chunkM - this.overlapM), Math.min(this.route.length, (index + 1) * this.chunkM + this.overlapM));
    // Keep the chunks asked for most recently: the ones around the car and those under rivals far up the road, which
    // the autopilot asks about in the same step. The oldest go first, so memory stays flat on a cross-country drive.
    this.chunks.set(index, chunk);
    if (this.chunks.size > MAX_CHUNKS) this.chunks.delete(this.chunks.keys().next().value!);
    this.lastIndex = index; this.last = chunk;
    return chunk;
  }

  /** Minimum-curvature offsets between fromM and toM, coarse spacing first, each level seeding the next. */
  private solve(fromM: number, toM: number): Chunk {
    const levels = [64, 32, 16, this.spacingM].filter((h, i, all) => h >= this.spacingM && all.indexOf(h) === i);
    let previous: { spacingM: number; offsets: Float64Array } | null = null, result: Chunk | null = null;
    for (const spacingM of levels) {
      const n = Math.max(3, Math.round((toM - fromM) / spacingM) + 1), step = (toM - fromM) / (n - 1);
      const cx = new Float64Array(n), cz = new Float64Array(n), nx = new Float64Array(n), nz = new Float64Array(n), lows = new Float64Array(n), highs = new Float64Array(n), offsets = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const s = fromM + i * step, p = this.route.sample(s), [low, high] = this.options.limits(s, p.width);
        cx[i] = p.x; cz[i] = p.z; lows[i] = Math.min(low, high); highs[i] = Math.max(low, high);
      }
      for (let i = 0; i < n; i++) {
        // The normal from the neighbouring centre points, so a polyline vertex does not kink it.
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = cx[b]! - cx[a]!, dz = cz[b]! - cz[a]!, length = Math.hypot(dx, dz) || 1;
        nx[i] = dz / length; nz[i] = -dx / length;
        const seeded = previous ? this.resample(previous, fromM + i * step - fromM) : 0;
        offsets[i] = clamp(seeded, lows[i]!, highs[i]!);
      }
      const px = new Float64Array(n), pz = new Float64Array(n);
      for (let i = 0; i < n; i++) { px[i] = cx[i]! + nx[i]! * offsets[i]!; pz[i] = cz[i]! + nz[i]! * offsets[i]!; }
      const iterations = previous ? 60 : 400;
      // A function of its own, so the browser compiles it once instead of running each new solve's loop slowly.
      for (let pass = 0; pass < iterations; pass++) sweep(n, cx, cz, nx, nz, px, pz, lows, highs, offsets);
      const curvatures = new Float64Array(n);
      for (let i = 1; i < n - 1; i++) curvatures[i] = curvature3(px[i - 1]!, pz[i - 1]!, px[i]!, pz[i]!, px[i + 1]!, pz[i + 1]!);
      curvatures[0] = curvatures[1] ?? 0; curvatures[n - 1] = curvatures[n - 2] ?? 0;
      // Light smoothing: the centreline's vertices still leave a little noise at the finest spacing.
      const smooth = Float64Array.from(curvatures, (k, i) => (curvatures[Math.max(0, i - 1)]! + 2 * k + curvatures[Math.min(n - 1, i + 1)]!) / 4);
      previous = { spacingM: step, offsets };
      result = { fromM, spacingM: step, offsets, curvatures: smooth, lows, highs };
    }
    return result!;
  }
  private resample(level: { spacingM: number; offsets: Float64Array }, alongM: number): number {
    const f = clamp(alongM / level.spacingM, 0, level.offsets.length - 1), i = Math.min(level.offsets.length - 2, Math.floor(f)), t = f - i;
    return level.offsets[i]! + (level.offsets[i + 1]! - level.offsets[i]!) * t;
  }
}

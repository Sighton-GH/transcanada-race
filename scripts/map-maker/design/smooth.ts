/**
 * Least squares on a chain of evenly spaced points. Each unknown touches only its next few neighbours, so the
 * equations are a narrow band and solving them takes a time in proportion to the length of the road.
 */
export class Band {
  readonly n: number;
  readonly width: number;
  /** Row i holds the entries (i, i), (i, i+1) ... (i, i+width). */
  readonly a: Float64Array;
  constructor(n: number, width: number) {
    this.n = n;
    this.width = width;
    this.a = new Float64Array(n * (width + 1));
  }
  /** Adds weight * row' * row for a row with these coefficients from column `at` on. */
  add(at: number, row: readonly number[], weight: number) {
    for (let i = 0; i < row.length; i++)
      for (let j = i; j < row.length; j++)
        this.a[(at + i) * (this.width + 1) + j - i] += weight * row[i] * row[j];
  }
  /** Splits the matrix once. The answer solves for as many right sides as wanted. */
  factor() {
    const { n, width: w } = this, l = this.a.slice(), s = w + 1;
    for (let i = 0; i < n; i++) {
      const d = l[i * s];
      if (!(d > 0))
        throw Error('The road equations have no answer at point ' + i);
      for (let j = 1; j <= w && i + j < n; j++) {
        const f = l[i * s + j] / d;
        for (let k = j; k <= w && i + k < n; k++)
          l[(i + j) * s + k - j] -= f * l[i * s + k];
        l[i * s + j] = f;
      }
    }
    return (b: Float64Array) => {
      const x = b.slice();
      for (let i = 0; i < n; i++)
        for (let j = 1; j <= w && i + j < n; j++)
          x[i + j] -= l[i * s + j] * x[i];
      for (let i = 0; i < n; i++)
        x[i] /= l[i * s];
      for (let i = n - 1; i >= 0; i--)
        for (let j = 1; j <= w && i + j < n; j++)
          x[i] -= l[i * s + j] * x[i + j];
      return x;
    };
  }
}
export const second = [1, -2, 1], third = [-1, 3, -3, 1];
export interface Wish { row: readonly number[]; weight: (i: number) => number; goal?: (i: number) => number }
export interface Limit {
  row: readonly number[];
  lo: ArrayLike<number>;
  hi: ArrayLike<number>;
  /** Left out: never crossed. A number: may be crossed, at this price for the square of the excess. */
  price?: number;
  /** How stiffly the search holds to it. */
  rho: number;
}
/**
 * The values that keep best to the wishes, a sum of squares, and stay within the limits. Entry i of a wish or limit
 * takes the values from i on. Alternating directions: the band is split once for each stiffness, then every round
 * costs one pass along the road.
 */
export function within(n: number, wishes: Wish[], limits: Limit[], rounds: number, start?: ArrayLike<number>) {
  const width = Math.max(...[...wishes, ...limits].map(v => v.row.length)) - 1, x = Float64Array.from({ length: n }, (_, i) => start?.[i] ?? 0);
  const base = new Float64Array(n), held = limits.map(l => ({ z: new Float64Array(n - l.row.length + 1), u: new Float64Array(n - l.row.length + 1), rho: l.rho }));
  const apply = (row: readonly number[], v: Float64Array, i: number) => {
    let sum = 0;
    for (let j = 0; j < row.length; j++)
      sum += row[j] * v[i + j];
    return sum;
  };
  for (const { row, weight, goal } of wishes)
    if (goal)
      for (let i = 0; i <= n - row.length; i++)
        for (let j = 0; j < row.length; j++)
          base[i + j] += weight(i) * goal(i) * row[j];
  const split = () => {
    const band = new Band(n, width);
    for (let i = 0; i < n; i++)
      band.add(i, [1], 1e-9);
    for (const { row, weight } of wishes)
      for (let i = 0; i <= n - row.length; i++)
        band.add(i, row, weight(i));
    limits.forEach(({ row }, k) => {
      for (let i = 0; i <= n - row.length; i++)
        band.add(i, row, held[k].rho);
    });
    return band.factor();
  };
  let answer = split(), out: Float64Array = x;
  limits.forEach((l, k) => held[k].z.forEach((_, i, z) => z[i] = Math.min(l.hi[i], Math.max(l.lo[i], apply(l.row, x, i)))));
  for (let round = 1; round <= rounds; round++) {
    const b = base.slice();
    limits.forEach(({ row }, k) => {
      const { z, u, rho } = held[k];
      for (let i = 0; i < z.length; i++)
        for (let j = 0; j < row.length; j++)
          b[i + j] += rho * (z[i] - u[i]) * row[j];
    });
    out = answer(b);
    let changed = false;
    limits.forEach(({ row, lo, hi, price }, k) => {
      const h = held[k];
      let miss = 0, move = 0;
      for (let i = 0; i < h.z.length; i++) {
        const v = apply(row, out, i) + h.u[i], edge = Math.min(hi[i], Math.max(lo[i], v));
        const z = price == null || v === edge ? edge : (h.rho * v + price * edge) / (h.rho + price);
        miss = Math.max(miss, Math.abs(v - h.u[i] - z));
        move = Math.max(move, Math.abs(z - h.z[i]));
        h.u[i] = v - z;
        h.z[i] = z;
      }
      // Keep the two kinds of error alike, which is what makes the search end soon.
      if (round % 40 === 0 && round < rounds * .7 && miss + move > 1e-9) {
        const factor = miss > 8 * move ? 3 : move > 8 * miss ? 1 / 3 : 1;
        if (factor !== 1) {
          h.rho *= factor;
          h.u.forEach((v, i, u) => u[i] = v / factor);
          changed = true;
        }
      }
    });
    if (changed)
      answer = split();
  }
  return out;
}

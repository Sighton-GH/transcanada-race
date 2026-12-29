import type { Grid } from '../types.ts';
import { clamp, sample } from '../geometry.ts';
const made = new WeakMap<Grid, Float32Array>();
/** The weights of a cubic B-spline that goes through every value of a row, found in two passes along it. */
export function through(row: Float64Array) {
  const n = row.length, pole = Math.sqrt(3) - 2;
  if (n < 2)
    return row;
  // Beyond its ends the row is taken as mirrored.
  let near = pole, far = pole ** (n - 1), sum = row[0] + far * row[n - 1];
  far *= far / pole;
  for (let i = 1; i < n - 1; i++) {
    sum += (near + far) * row[i];
    near *= pole;
    far /= pole;
  }
  row[0] = sum / (1 - near * near);
  for (let i = 1; i < n; i++)
    row[i] += pole * row[i - 1];
  row[n - 1] = pole / (pole * pole - 1) * (row[n - 1] + pole * row[n - 2]);
  for (let i = n - 2; i >= 0; i--)
    row[i] = pole * (row[i + 1] - row[i]);
  for (let i = 0; i < n; i++)
    row[i] *= 6;
  return row;
}
/** Fills missing heights from their neighbours, ring by ring, so that a gap does not spoil the land beside it. */
function whole(g: Grid) {
  const z = Float64Array.from(g.values, v => v === g.nodata ? NaN : v);
  let open = [...z.keys()].filter(i => Number.isNaN(z[i]));
  while (open.length && open.length < z.length) {
    const next: number[] = [], add: [number, number][] = [];
    for (const i of open) {
      const x = i % g.cols, near = [x ? i - 1 : -1, x < g.cols - 1 ? i + 1 : -1, i - g.cols, i + g.cols].filter(j => j >= 0 && j < z.length && Number.isFinite(z[j]));
      if (near.length)
        add.push([i, near.reduce((s, j) => s + z[j], 0) / near.length]);
      else
        next.push(i);
    }
    for (const [i, v] of add)
      z[i] = v;
    open = next;
  }
  return z;
}
function weights(g: Grid) {
  let c = made.get(g);
  if (!c) {
    const z = whole(g);
    for (let j = 0; j < g.rows; j++)
      z.set(through(z.slice(j * g.cols, (j + 1) * g.cols)), j * g.cols);
    for (let i = 0; i < g.cols; i++)
      through(Float64Array.from({ length: g.rows }, (_, j) => z[i + j * g.cols])).forEach((v, j) => z[i + j * g.cols] = v);
    made.set(g, c = Float32Array.from(z));
  }
  return c;
}
const basis = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
/**
 * One surface through all the given heights, without the creases that lines between them leave. Beside a sudden step
 * it would swing past the given heights: it stays within the heights round it, let out by a sixth of their difference.
 */
export function spline(g: Grid, x: number, y: number, bound = true) {
  const plain = sample(g, x, y);
  if (!Number.isFinite(plain))
    return plain;
  const c = weights(g), u = clamp((x - g.west) / g.cell, 0, g.cols - 1), v = clamp((g.north - y) / (g.dy ?? g.cell), 0, g.rows - 1);
  const i = Math.min(g.cols - 2, Math.floor(u)), j = Math.min(g.rows - 2, Math.floor(v)), a = basis(u - i), b = basis(v - j);
  let z = 0, low = Infinity, high = -Infinity;
  const turn = (k: number, n: number) => k < 0 ? -k : k > n - 1 ? 2 * n - 2 - k : k;
  for (let q = 0; q < 4; q++)
    for (let p = 0; p < 4; p++)
      z += a[p] * b[q] * c[clamp(turn(i + p - 1, g.cols), 0, g.cols - 1) + clamp(turn(j + q - 1, g.rows), 0, g.rows - 1) * g.cols];
  if (!bound)
    return z;
  for (const k of [i + j * g.cols, i + 1 + j * g.cols, i + (j + 1) * g.cols, i + 1 + (j + 1) * g.cols]) {
    const h = g.values[k];
    if (h === g.nodata || !Number.isFinite(h))
      return plain;
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  const loose = (high - low) / 6 + .5;
  return clamp(z, low - loose, high + loose);
}

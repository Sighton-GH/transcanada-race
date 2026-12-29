import type { Grid } from '../types.ts';
import { clamp, sample } from '../geometry.ts';
// The harmonic mean gives a zero tangent at a peak or trough. Each interval stays
// within its two endpoint values, including at edges with a repeated sample.
export function hermite(a: number, b: number, c: number, d: number, t: number) {
  const tangent = (x: number, y: number) => x * y > 0 ? 2 * x * y / (x + y) : 0;
  const u = tangent(b - a, c - b), v = tangent(c - b, d - c);
  return b + (c - b) * t * t * (3 - 2 * t) + t * (1 - t) * ((1 - t) * u - t * v);
}
export function smooth(g: Grid, x: number, y: number) {
  const z = sample(g, x, y);
  if (!Number.isFinite(z))
    return z;
  const a = (x - g.west) / g.cell, b = (g.north - y) / (g.dy ?? g.cell), u = Math.floor(a), v = Math.floor(b);
  function row(j: number) {
    const offset = clamp(j, 0, g.rows - 1) * g.cols;
    const at = (i: number) => {
      const h = g.values[offset + clamp(i, 0, g.cols - 1)];
      return h === g.nodata ? NaN : h;
    };
    return hermite(at(u - 1), at(u), at(u + 1), at(u + 2), a - u);
  }
  const value = hermite(row(v - 1), row(v), row(v + 1), row(v + 2), b - v);
  return Number.isFinite(value) ? value : z;
}

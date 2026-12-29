import { solve } from './rules.ts';
import type { Station } from '../types.ts';
export function dynamic(a: Station[], z: number[], limit: number) {
  const rows = z.map(h => Array.from({ length: 25 }, (_, j) => h + (j - 12) * .75));
  return solve(rows, (v, i) => Math.abs(v - z[i]) * (v < z[i] ? 1.25 : 1), (u, v, i) => {
    const dz = Math.abs(v - u), excess = Math.max(0, dz - limit * (a[i].s - a[i - 1].s));
    return dz * dz + 1000 * excess ** 2;
  });
}

import type { XY } from '../types.ts';
export function grow(n: number) {
  const roads: XY[][] = [[[-n, 0], [n, 0]]];
  for (let i = -n + 50; i < n; i += 85)
    for (const side of [-1, 1])
      roads.push([[i, 0], [i, side * 60], [i + side * 22, side * n * (.5 + .4 * Math.cos(i) ** 2)]]);
  return roads;
}

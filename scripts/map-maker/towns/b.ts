import type { XY } from '../types.ts';
export function grid(n: number, z: (x: number, y: number) => number) {
  const roads: XY[][] = [];
  for (let i = -n; i <= n; i += 90) {
    const row: XY[] = [], col: XY[] = [];
    for (let j = -n; j <= n; j += 30) {
      const bend = Math.max(-18, Math.min(18, z(i, j) - z(0, 0)));
      row.push([i + bend, j]);
      col.push([j, i + bend]);
    }
    roads.push(row, col);
  }
  return roads;
}

import { solve } from './rules.ts';
import { dist } from '../geometry.ts';
import type { XY } from '../types.ts';
export function corridor(options: XY[][], cost: (p: XY, i: number) => number, height: (x: number, y: number) => number) {
  return solve(options, cost, (a, b) => dist(a, b) * .25 + Math.abs(height(...a) - height(...b)) * 4);
}

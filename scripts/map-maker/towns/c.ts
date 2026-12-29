import { grow } from './a.ts';
import { grid } from './b.ts';
export function layered(n: number, z: (x: number, y: number) => number) {
  const core = grow(n * .5);
  const edges = grid(n, z).filter(path => Math.abs(path[0][0] + path[0][1] + n) > n * .4);
  return [...core, ...edges];
}

import type { XY, Ground, Feature } from '../types.ts';
import { mix, dist } from '../geometry.ts';
// Pool adjacent violators to minimise squared changes under a downstream fall constraint.
export function downstream(values: number[]) {
  const blocks: {
    sum: number;
    n: number;
  }[] = [];
  for (const value of values) {
    blocks.push({ sum: value, n: 1 });
    while (blocks.length > 1) {
      const a = blocks.at(-2)!, b = blocks.at(-1)!;
      if (a.sum / a.n >= b.sum / b.n)
        break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  }
  return blocks.flatMap(b => Array<number>(b.n).fill(b.sum / b.n));
}
export function levels(f: Feature, g: Ground) {
  const path: XY[] = [f.path[0]];
  for (let i = 1; i < f.path.length; i++) {
    const a = f.path[i - 1], b = f.path[i], n = Math.ceil(dist(a, b) / 40);
    for (let j = 1; j <= n; j++)
      path.push(mix(a, b, j / n));
  }
  const heights = path.map(p => g.height(...p));
  // Water goes through a rise in a cut of its own rather than over the land on a bank.
  let most = Infinity;
  const fitted = downstream(heights.map(h => f.p.levelM ?? h)).map((h, i) => most = Math.min(most, h, f.p.levelM ?? heights[i] - .3));
  const tolerance = f.p.maxLevelChangeM ?? 5;
  const misses = heights.filter((h, i) => Math.abs(h - fitted[i]) > tolerance).length;
  return { path, fitted, misses, tolerance };
}

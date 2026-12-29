import { mix, dist } from '../geometry.ts';
import type { XY } from '../types.ts';
export function relax(options: XY[][], cost: (p: XY, i: number) => number) {
  let path = options.map(a => a[Math.floor(a.length / 2)]);
  const loads = options.map((a, i) => a.map(q => cost(q, i)));
  for (let pass = 0; pass < 24; pass++)
    path = options.map((a, i) => {
      if (a.length === 1)
        return a[0];
      const target = mix(path[i - 1], path[i + 1], .5);
      const score = (j: number) => loads[i][j] + dist(a[j], target) ** 2 * .05 + dist(path[i], a[j]) * .4;
      let k = 0;
      for (let j = 1; j < a.length; j++)
        if (score(j) < score(k))
          k = j;
      return a[k];
    });
  return path;
}

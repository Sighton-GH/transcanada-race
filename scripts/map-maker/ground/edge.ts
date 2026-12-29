import type { Atlas, XY } from '../types.ts';
import { clamp, sample } from '../geometry.ts';
import { ocean } from './drainage.ts';
export function extend(m: Atlas) {
  const sea = ocean(m), memo = new Map<string, [
    number,
    number
  ]>();
  return (p: XY, z: number) => {
    if (sea(p))
      return 0;
    let distance = Infinity, mean = z, rough = 0;
    for (const [id, g] of m.grids.entries()) {
      const dy = g.dy ?? g.cell, x = clamp(Math.round((p[0] - g.west) / g.cell), 0, g.cols - 1), y = clamp(Math.round((g.north - p[1]) / dy), 0, g.rows - 1);
      const d = Math.hypot(p[0] - g.west - g.cell * x, p[1] - g.north + dy * y);
      if (d >= distance)
        continue;
      const key = id + ':' + x + ':' + y;
      let stats = memo.get(key);
      if (!stats) {
        let sum = 0, squares = 0, n = 0;
        for (let i = -4; i <= 4; i++)
          for (let j = -4; j <= 4; j++) {
            const h = sample(g, g.west + (x + i) * g.cell, g.north - (y + j) * dy);
            if (Number.isFinite(h)) {
              sum += h;
              squares += h * h;
              n++;
            }
          }
        if (!n)
          continue;
        stats = [sum / n, Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2))];
        memo.set(key, stats);
      }
      distance = d;
      [mean, rough] = stats;
    }
    const blend = 1 - Math.exp(-distance / 8500);
    const relief = Math.sin(p[0] / 3700) * Math.cos(p[1] / 4900) + .25 * Math.sin((p[0] + p[1]) / 870);
    return z === 0 && mean <= 1 ? 0 : z + blend * (mean - z + rough * relief);
  };
}

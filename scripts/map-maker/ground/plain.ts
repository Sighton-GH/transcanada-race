import type { Atlas, Ground } from '../types.ts';
import { sample, inside, index, clamp } from '../geometry.ts';
export function plain(m: Atlas, interpolate = sample): Ground {
  const nearby = index(m.features.filter(f => f.layer === 'cover'), f => f.path, 1000);
  const grid = (x: number, y: number) => m.grids.find(g => Number.isFinite(sample(g, x, y)));
  return {
    height(x, y) {
      let h = NaN;
      for (let i = m.grids.length - 1; i >= 0; i--) {
        const g = m.grids[i], z = interpolate(g, x, y);
        if (!Number.isFinite(z))
          continue;
        const u = (x - g.west) / g.cell, v = (g.north - y) / (g.dy ?? g.cell);
        // A fine grid takes over from a coarse one across a whole cell of the coarse one, or its edge would be a cliff.
        h = Number.isFinite(h) ? h + (z - h) * clamp(Math.min(u, v, g.cols - 1 - u, g.rows - 1 - v) * g.cell / Math.max(g.cell, m.grids[i + 1]?.cell ?? 0)) : z;
      }
      if (Number.isFinite(h))
        return h;
      let best = Infinity, value = 0;
      for (const g of m.grids) {
        const a = clamp(x, g.west, g.west + (g.cols - 1) * g.cell), b = clamp(y, g.north - (g.rows - 1) * (g.dy ?? g.cell), g.north);
        const d = Math.hypot(a - x, b - y), z = sample(g, a, b);
        if (d < best && Number.isFinite(z)) {
          value = z;
          best = d;
        }
      }
      return value;
    },
    cover(x, y) {
      for (const g of m.cover) {
        const k = g.legend?.[sample(g, x, y, true)];
        if (k)
          return k;
      }
      return nearby([[x, y]]).find(f => inside([x, y], f.path) && !f.holes?.some(r => inside([x, y], r)))?.p.cover ?? 'grassland';
    }, cellM: (x, y) => grid(x, y)?.cell ?? Infinity
  };
}

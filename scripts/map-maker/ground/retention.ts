import type { Atlas, Ground, XY } from '../types.ts';
import { plain } from './now.ts';
import { mix, dist, nearest, index } from '../geometry.ts';
export function preservation(m: Atlas, g: Ground, exhaustive = false) {
  const source = plain(m);
  const channels = index(m.features.filter(f => f.layer === 'water' && f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, width: f.p.widthM ?? Math.max(6, 3 * Math.sqrt(f.p.flowM3s ?? 0)) }))), v => [v.a, v.b], 500);
  let surveyed = 0;
  let worst = 0, count = 0;
  const rivers = [], coasts = [];
  for (const f of m.features) {
    if (f.layer === 'water' && f.shape === 'LineString') {
      let rise = 0, delta = 0, last = Infinity;
      for (let i = 1; i < f.path.length; i++) {
        const a = f.path[i - 1], b = f.path[i], steps = Math.max(1, Math.ceil(dist(a, b) / 40));
        for (let j = 0; j <= steps; j++) {
          const p = mix(a, b, j / steps), z = g.height(...p);
          rise = Math.max(rise, z - last);
          delta = Math.max(delta, Math.abs(source.height(...p) - z));
          last = z;
        }
      }
      const fall = (h: Ground) => h.height(...f.path[0]) - h.height(...f.path.at(-1)!);
      rivers.push({ id: f.id, changeOfFallM: fall(g) - fall(source), worstBedRiseM: rise, maxCarveM: delta });
    }
    if (f.layer === 'coast') {
      let change = 0;
      for (const q of f.path)
        change = Math.max(change, Math.abs(g.height(...q) - source.height(...q)));
      coasts.push({ id: f.id, horizontalShiftM: 0, maxVerticalChangeM: change });
    }
  }
  for (const grid of m.grids) {
    const step = exhaustive ? 1 : Math.max(1, Math.ceil(grid.values.length / 100000));
    for (let i = 0; i < grid.values.length; i += step) {
      const z = grid.values[i], p: XY = [grid.west + i % grid.cols * grid.cell, grid.north - Math.floor(i / grid.cols) * (grid.dy ?? grid.cell)];
      if (z === grid.nodata || !Number.isFinite(z) || g.cellM(...p) !== grid.cell)
        continue;
      const delta = Math.abs(z - g.height(...p));
      worst = Math.max(worst, delta);
      if (!channels([p], 500).some(v => dist(p, nearest(p, v.a, v.b)) <= v.width))
        surveyed = Math.max(surveyed, delta);
      count++;
    }
  }
  return { maxChangeOutsideBeds: surveyed, checked: count, maxChangeIncludingBeds: worst, coasts, rivers };
}

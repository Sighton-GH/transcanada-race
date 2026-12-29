import type { Atlas, Ground, XY } from '../types.ts';
import { ocean, shoreline } from './coast.ts';
import { channel } from './index.ts';
import { plain } from './plain.ts';
import { mix, dist, nearest, index, sample } from '../geometry.ts';
/** The value that one in twenty exceeds. */
const usual = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(.95 * (list.length - 1))] ?? 0;
/** What the ground keeps of the map, as a table for the report. */
export function terrainTable(row: ReturnType<typeof preservation>) {
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), 0).toFixed(2);
  return [
    '## What the ground keeps, in metres', '|Given heights compared|Land|River beds included|Height at the coast|Change in a river\'s fall|A bed rising downstream|', '|---:|---:|---:|---:|---:|---:|',
    '|' + [row.checked, row.maxChangeOutsideBeds.toFixed(2), row.maxChangeIncludingBeds.toFixed(2), most(row.coasts.map(c => c.shoreHeightM)), most(row.rivers.map(r => Math.abs(r.changeOfFallM))), most(row.rivers.map(r => r.worstBedRiseM))].join('|') + '|'
  ].join('\n');
}
export function preservation(m: Atlas, g: Ground, exhaustive = false) {
  const source = plain(m), sea = ocean(m);
  const channels = index(m.features.filter(f => f.layer === 'water' && f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, width: channel(f.p).width / 2 + channel(f.p).bank }))), v => [v.a, v.b], 500);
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
      // The shore is where the sea ends, so the ground there is at the level of the sea. Where the map was cut off there is none.
      const shore = shoreline({ ...m, features: [f] }, sea);
      coasts.push({ id: f.id, shoreHeightM: usual(shore.map(v => Math.abs(g.height(...v.a)))) });
    }
  }
  for (const grid of m.grids) {
    const step = exhaustive ? 1 : Math.max(1, Math.ceil(grid.values.length / 100000));
    for (let i = 0; i < grid.values.length; i += step) {
      const z = grid.values[i], p: XY = [grid.west + i % grid.cols * grid.cell, grid.north - Math.floor(i / grid.cols) * (grid.dy ?? grid.cell)];
      if (z === grid.nodata || !Number.isFinite(z) || g.cellM(...p) !== grid.cell)
        continue;
      // In the margin where a fine grid takes over from a coarse one, the two share the ground.
      const margin = Math.min(p[0] - grid.west, grid.north - p[1], grid.west + (grid.cols - 1) * grid.cell - p[0], p[1] - grid.north + (grid.rows - 1) * (grid.dy ?? grid.cell));
      if (m.grids.some(o => o.cell > grid.cell && margin < o.cell && Number.isFinite(sample(o, ...p))))
        continue;
      // Coarse heights and a finer shore can disagree: the shore counts.
      if (sea(p))
        continue;
      const delta = Math.abs(z - g.height(...p));
     
      worst = Math.max(worst, delta);
      if (g.water?.(...p) == null && !channels([p], 500).some(v => dist(p, nearest(p, v.a, v.b)) <= v.width))
        surveyed = Math.max(surveyed, delta);
      count++;
    }
  }
  return { maxChangeOutsideBeds: surveyed, checked: count, maxChangeIncludingBeds: worst, coasts, rivers };
}

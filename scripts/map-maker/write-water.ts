import type { ShapedGround } from './ground/index.ts';
import type { Plan } from './write-leg.ts';
import type { XY } from './types.ts';
import { dist, index, inside } from './geometry.ts';
/**
 * The levels of the water beside the road, for the game's sheets: rivers downstream, lakes and the sea at rest. A made
 * road knows them, where Highway 1 has to read them from the surveyed banks. Each point: latitude, longitude, height,
 * metres from the middle of the water to its shore. `kind` is 0 for still water and 1 for a river.
 */
export function waterLevels({ parts, geo }: Plan, g: ShapedGround) {
  const road = parts.flat().filter((_, i) => i % 5 === 0).map((q): XY => [q.e, q.n]), near = index(road, q => [q], 1000);
  const close = (p: XY, reach: number) => near([p], reach).some(q => dist(p, q) < reach);
  const bodies: { kind: number; points: number[][] }[] = [];
  const point = (p: XY, h: number, half: number) => { const v = geo(p, h); return [v.lat, v.lon, v.height, half]; };
  for (const w of g.waters) {
    if (!w.still) {
      let run: number[][] = [];
      w.path.forEach((p, i) => {
        if (close(p, 5000))
          run.push(point(p, w.levels[i], Math.max(3, w.width / 2)));
        if ((i === w.path.length - 1 || !close(p, 5000)) && run.length) {
          if (run.length > 1)
            bodies.push({ kind: 1, points: run });
          run = [];
        }
      });
      continue;
    }
    // Still water: one level, given at places spread over it.
    const xs = w.path.map(p => p[0]), ys = w.path.map(p => p[1]), step = Math.max(40, Math.min(300, w.width / 3));
    const west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys);
    for (let x = west + step / 2; x < Math.max(east, west + step); x += step)
      for (let y = south + step / 2; y < Math.max(north, south + step); y += step)
        if (inside([x, y], w.path) && close([x, y], 5000))
          bodies.push({ kind: 0, points: [point([x, y], w.levels[0], step), point([x + 1, y], w.levels[0], step)] });
  }
  const seen = new Set<string>(), step = 300;
  for (const [x, y] of road)
    for (let i = Math.floor((x - 3500) / step); i <= (x + 3500) / step; i++)
      for (let j = Math.floor((y - 3500) / step); j <= (y + 3500) / step; j++) {
        const k = i + ',' + j, p: XY = [(i + .5) * step, (j + .5) * step];
        if (!seen.has(k) && dist(p, [x, y]) < 3500 && g.sea(p))
          bodies.push({ kind: 0, points: [point(p, 0, step), point([p[0] + 1, p[1]], 0, step)] });
        seen.add(k);
      }
  return { schema: 'tcr-water-levels/1', bodies };
}

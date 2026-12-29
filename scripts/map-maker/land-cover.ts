import type { Atlas, Design, Ground, Props, XY } from './types.ts';
import { index, inside, sample } from './geometry.ts';
import { noise } from './ground/valleys.ts';
/** The words of map-format.md for cover, as the tags that the game's land compiler reads. */
const tags: Record<string, Props> = {
  'broadleaf-forest': { natural: 'wood', leaf_type: 'broadleaved' }, rainforest: { natural: 'wood', leaf_type: 'broadleaved' }, 'cloud-forest': { natural: 'wood', leaf_type: 'broadleaved' },
  'conifer-forest': { natural: 'wood', leaf_type: 'needleleaved' }, 'dry-forest': { natural: 'wood' }, plantation: { landuse: 'orchard' }, farmland: { landuse: 'farmland' },
  scrub: { natural: 'scrub' }, alpine: { natural: 'fell' }, savannah: { natural: 'grassland' }, grassland: { natural: 'grassland' }, wetland: { natural: 'wetland' }, beach: { natural: 'beach' },
  salt: { natural: 'sand' }, rock: { natural: 'bare_rock' }, snow: { natural: 'glacier' }, 'built-up': { landuse: 'residential' }
};
export const coverTags = (cover: string): Props | undefined => tags[cover];
export interface CoverArea { cover: string; path: XY[]; holes: XY[][] }
const STEP = 40, REACH = 1700;
/** Rings round a set of squares, their corners cut. The largest is the outline, the others are holes. */
export function rings(squares: [number, number][], step: number): XY[][] {
  const has = new Set(squares.map(([i, j]) => i + ',' + j)), next = new Map<string, [number, number][]>();
  const edge = (a: [number, number], b: [number, number]) => {
    const k = String(a), list = next.get(k);
    if (list)
      list.push(b);
    else
      next.set(k, [b]);
  };
  for (const [i, j] of squares) {
    if (!has.has(i + ',' + (j - 1)))
      edge([i, j], [i + 1, j]);
    if (!has.has((i + 1) + ',' + j))
      edge([i + 1, j], [i + 1, j + 1]);
    if (!has.has(i + ',' + (j + 1)))
      edge([i + 1, j + 1], [i, j + 1]);
    if (!has.has((i - 1) + ',' + j))
      edge([i, j + 1], [i, j]);
  }
  const out: { path: XY[]; size: number }[] = [];
  for (const start of [...next.keys()]) {
    while (next.get(start)?.length) {
      const corners: [number, number][] = [];
      let k = start, from: [number, number] | undefined;
      do {
        const at = k.split(',').map(Number) as [number, number], ways = next.get(k)!;
        // Where two squares touch at a corner only, keep to the left, so that a ring never crosses itself.
        let pick = 0;
        if (ways.length > 1 && from) {
          const u = [at[0] - from[0], at[1] - from[1]];
          pick = ways.findIndex(w => u[0] * (w[1] - at[1]) - u[1] * (w[0] - at[0]) > 0);
        }
        const to = ways.splice(Math.max(0, pick), 1)[0];
        corners.push(at);
        from = at;
        k = String(to);
      } while (k !== start);
      let path = corners.map((p, i): XY => { const q = corners[(i + 1) % corners.length]; return [(p[0] + q[0]) / 2 * step, (p[1] + q[1]) / 2 * step]; });
      // Drop what lies on a straight side, then round the rest once.
      path = path.filter((p, i) => { const a = path.at(i - 1)!, b = path[(i + 1) % path.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-6; });
      path = path.flatMap((p, i): XY[] => { const a = path.at(i - 1)!, b = path[(i + 1) % path.length]; return [[p[0] * .75 + a[0] * .25, p[1] * .75 + a[1] * .25], [p[0] * .75 + b[0] * .25, p[1] * .75 + b[1] * .25]]; });
      const size = Math.abs(path.reduce((s, p, i) => { const q = path[(i + 1) % path.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0));
      if (path.length > 2)
        out.push({ path: [...path, path[0]], size });
    }
  }
  return out.sort((a, b) => b.size - a.size).map(v => v.path);
}
/**
 * The cover grids of a map as areas of land beside the road. A coarse grid gives squares of hundreds of metres; their
 * borders wind here as woods and fields do. Where the map draws areas itself, the grid is silent. Land that neither
 * speaks of is grass, or the game would grow the forests of its own mountains there.
 */
export function coverAreas(m: Atlas, g: Ground, d: Design): CoverArea[] {
  const drawn = index(m.features.filter(f => f.shape === 'Polygon' && ['cover', 'land-use', 'water'].includes(f.layer)), f => f.path, 800), seed = m.meta.seed ?? 1;
  const kind = new Map<string, string>(), r = Math.ceil(REACH / STEP);
  const seen = new Set<string>();
  for (const [n, q] of d.stations.entries()) {
    if (n % 8 && n !== d.stations.length - 1)
      continue;
    const u = Math.floor(q.e / STEP), v = Math.floor(q.n / STEP);
    for (let i = u - r; i <= u + r; i++)
      for (let j = v - r; j <= v + r; j++) {
        const k = i + ',' + j;
        if (seen.has(k) || (i - u) ** 2 + (j - v) ** 2 > r * r)
          continue;
        seen.add(k);
        const x = (i + .5) * STEP, y = (j + .5) * STEP, own = m.cover.find(c => c.legend?.[sample(c, x, y, true)]);
        if (drawn([[x, y]]).some(f => inside([x, y], f.path) && !f.holes?.some(h => inside([x, y], h))))
          continue;
        const cell = own?.cell ?? 0, bend = Math.min(cell * .45, 180), cover = !own ? 'grassland' : g.cover(x + bend * (noise(x, y, cell * .6 + 60, seed + 11) + .4 * noise(x, y, 90, seed + 12)), y + bend * (noise(x, y, cell * .6 + 60, seed + 13) + .4 * noise(x, y, 90, seed + 14)));
        if (tags[cover] && !g.water?.(x, y) && g.water?.(x, y) !== 0)
          kind.set(k, cover);
      }
  }
  const out: CoverArea[] = [];
  for (const [start, cover] of kind) {
    const squares: [number, number][] = [], queue = [start];
    if (!kind.has(start))
      continue;
    kind.delete(start);
    while (queue.length) {
      const [i, j] = queue.pop()!.split(',').map(Number);
      squares.push([i, j]);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = (i + a) + ',' + (j + b);
        if (kind.get(k) === cover) {
          kind.delete(k);
          queue.push(k);
        }
      }
    }
    const [path, ...holes] = rings(squares, STEP);
    if (squares.length > 2 && path)
      out.push({ cover, path, holes });
  }
  return out;
}

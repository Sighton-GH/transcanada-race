import { ocean, shoreline, nearShore } from './coast.ts';
import { spline } from './spline.ts';
import { confluences, levels } from './river.ts';
import { valleys, noise } from './valleys.ts';
import { plain } from './plain.ts';
import type { Atlas, Feature, Ground, XY } from '../types.ts';
import { clamp, dist, nearest, index, inside } from '../geometry.ts';
/** How wide and deep a river is, and how far beside the water the land belongs to its banks. */
export function channel(p: { widthM?: number; flowM3s?: number }) {
  const width = p.widthM ?? Math.max(6, 3 * Math.sqrt(p.flowM3s ?? 0)), deep = Math.min(6, .6 + width * .05 + Math.cbrt(p.flowM3s ?? 0) * .12);
  return { width, deep, bank: 2 * deep + 8 };
}
export interface Water { id: string; still: boolean; width: number; path: XY[]; levels: number[] }
export interface ShapedGround extends Ground {
  /** Rivers with their levels, downstream, and lakes with one level. */
  waters: Water[];
  sea(p: XY): boolean;
}
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
/** A lake stands as high as the low land round it or as the heights within it, whichever is lower, unless the map gives its level. */
function lakeLevel(f: Feature, g: Ground) {
  if (f.p.levelM != null)
    return f.p.levelM as number;
  const at = (list: number[], share: number) => list.sort((a, b) => a - b)[Math.floor(list.length * share)] ?? Infinity;
  const [x, y] = [0, 1].map(k => f.path.reduce(([low, high], p) => [Math.min(low, p[k]), Math.max(high, p[k])], [Infinity, -Infinity])), within: number[] = [];
  for (let i = 0; i < 400; i++) {
    const p: XY = [x[0] + (x[1] - x[0]) * (i % 20 + .5) / 20, y[0] + (y[1] - y[0]) * (Math.floor(i / 20) + .5) / 20];
    if (inside(p, f.path) && !f.holes?.some(r => inside(p, r)) && Number.isFinite(g.cellM(...p)))
      within.push(g.height(...p));
  }
  const level = Math.min(at(f.path.filter(p => Number.isFinite(g.cellM(...p))).map(p => g.height(...p)), .1), at(within, .5));
  return Number.isFinite(level) ? level : g.height(...f.path[0]);
}
/** The ground of a made road: the given heights, valleys between them, river beds, banks and flood plains, beach or cliff. */
export function ground(m: Atlas): ShapedGround {
  const base = plain(m, spline), sea = ocean(m), seed = m.meta.seed ?? 1, waters: Water[] = [];
  const courses = m.features.filter(f => f.layer === 'water' && f.shape === 'LineString').map(f => ({ id: f.id, ...levels(f, base), ...channel(f.p) }));
  confluences(courses);
  const rivers = courses.flatMap(({ id, path, fitted, misses, tolerance, ...shape }) => {
    if (misses)
      m.notes.push({ level: 'note', where: id, what: misses + ' river samples outside ' + tolerance + ' m tolerance', why: 'Check flow direction and local ground before carving' });
    waters.push({ id, still: false, width: shape.width, path, levels: fitted });
    return path.slice(1).map((b, i) => ({ a: path[i], b, start: fitted[i], end: fitted[i + 1], ...shape }));
  });
  const streams = index(rivers, v => [v.a, v.b], 300), shore = nearShore(shoreline(m));
  const stream = (q: XY, reach: number) => {
    let best: { off: number; level: number; width: number; deep: number; bank: number } | undefined;
    for (const t of streams([q], reach)) {
      const p = nearest(q, t.a, t.b), off = Math.max(0, dist(q, p) - t.width / 2);
      if (off < reach && (!best || off < best.off || off === best.off && t.width > best.width))
        best = { off, width: t.width, deep: t.deep, bank: t.bank, level: t.start + (t.end - t.start) * dist(t.a, p) / (dist(t.a, t.b) || 1) };
    }
    return best;
  };
  // A river may come with its outline as well as its line: then the line has the levels.
  const lakes = m.features.filter(f => f.layer === 'water' && f.shape === 'Polygon' && !f.path.some(p => stream(p, 60))).map(f => {
    const level = lakeLevel(f, base), box = [0, 1].map(k => [Math.min(...f.path.map(p => p[k])), Math.max(...f.path.map(p => p[k]))]);
    waters.push({ id: f.id, still: true, width: Math.min(box[0][1] - box[0][0], box[1][1] - box[1][0]), path: f.path, levels: [level] });
    return { f, level, edge: index([f.path, ...f.holes ?? []].flatMap(ring => ring.slice(1).map((b, i) => ({ a: ring[i], b }))), v => [v.a, v.b], 60) };
  });
  const ponds = index(lakes, v => v.f.path, 400);
  /** The lake here or nearby, and how far inside (below zero) or outside its shore this place lies. */
  const lake = (q: XY, reach: number) => {
    let best: { level: number; off: number } | undefined;
    for (const { f, level, edge } of ponds([q], reach)) {
      // Farther out in a lake than this its bed is level.
      let off = 60;
      for (const t of edge([q], 60))
        off = Math.min(off, dist(q, nearest(q, t.a, t.b)));
      if (inside(q, f.path) && !f.holes?.some(r => inside(q, r)))
        off = -off;
      if (off < reach && (!best || off < best.off))
        best = { level, off };
    }
    return best;
  };
  const cut = valleys(m, base, p => stream(p, 24)?.level ?? lake(p, 0)?.level, sea);
  return {
    ...base, waters, sea, cover: (x, y) => sea([x, y]) ? 'sea' : base.cover(x, y),
    water(x, y) {
      const s = stream([x, y], .01);
      return s ? s.level : sea([x, y]) ? 0 : lake([x, y], 0)?.level;
    },
    height(x, y) {
      const q: XY = [x, y], h = base.height(x, y), cell = base.cellM(x, y);
      if (sea(q)) {
        // The sea bed falls away from the shore, and a river keeps its channel through the shallows.
        let off = 200;
        for (const t of shore([q], 200))
          off = Math.min(off, dist(q, nearest(q, t.a, t.b)));
        const s = stream(q, 30);
        return Math.min(-.3 - off * .03, h, s ? s.level - s.deep + s.off * .5 : 0);
      }
      if (!Number.isFinite(cell))
        return h;
      const slope = Math.hypot(base.height(x + 20, y) - base.height(x - 20, y), base.height(x, y + 20) - base.height(x, y - 20)) / 40, cover = base.cover(x, y);
      // What is smaller than the streams' own grid: soft swells, hardly any on fields. Nothing at a given height itself.
      const g = m.grids.find(v => v.cell === cell), away = g ? Math.min(1, Math.sin(Math.PI * (x - g.west) / cell) ** 2 + Math.sin(Math.PI * (g.north - y) / (g.dy ?? cell)) ** 2) : 1;
      const loose = away * clamp((cell - 20) / 60) * clamp(slope * 12, .1, 1.5) * (cover === 'farmland' ? .3 : 1);
      let z = h + cut(x, y) + loose * (noise(x, y, 47, seed + 3) * .5 + noise(x, y, 19, seed + 4) * .2);
      // There the shore and the flood plain have no say either.
      const hold = Math.min(1, 5 * away);
      let coast = Infinity;
      for (const t of shore([q], 260))
        coast = Math.min(coast, dist(q, nearest(q, t.a, t.b)));
      if (coast < 250) {
        // Low land comes down to the water as a beach, high land as a cliff.
        const cliff = slope > .22 || cover === 'rock' || z > 40, long = clamp(z * 6, 30, 240), low = cliff ? coast * 4 : coast * .05;
        z += (Math.min(z, Math.max(.02, low)) - z) * hold * (cliff ? 1 : ease(1 - coast / long));
      }
      const pond = lake(q, 60);
      if (pond) {
        const bed = pond.level + (pond.off < 0 ? Math.max(-5, -.4 + pond.off * .12) : .3 + pond.off * .06);
        z = pond.off < 0 ? Math.min(z, bed) : z + (bed - z) * (z > bed ? (1 - pond.off / 60) * .8 * hold : clamp(1 - pond.off / 15));
      }
      const s = stream(q, 400);
      if (s) {
        // Level land beside the river as wide as its floods reach, a bank down to it, and the bed under the water.
        const rise = .7 + Math.min(2.2, s.width * .03), plain = s.width * 1.5 + 14, up = s.level + rise + s.off * .012;
        const near = ease(1 - (s.off - plain * .4) / (plain * 2.2)), steep = clamp(1 - (slope - .12) / .2);
        z += (up - z) * near * (z > up ? hold * (.25 + .75 * steep) : hold + (1 - hold) * clamp(1 - s.off / s.bank));
        if (s.off < s.bank) {
          const bed = s.level - s.deep + s.off * .5;
          z = z < bed ? z + (bed - z) * (1 - s.off / s.bank) : bed;
        }
      }
      return z;
    }
  };
}

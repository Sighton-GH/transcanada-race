import { rules, solve } from './rules.ts';
import { nearest, dist, index, inside, hit } from '../geometry.ts';
import type { Atlas, Design, Ground, XY, Props } from '../types.ts';
import type { Plan } from '../write-leg.ts';
export type Works = 'bridge' | 'tunnel' | 'wall' | 'road' | 'culvert';
/** What this place alone would ask for, by height, water and houses. */
export function support(h: number, water: number, blocked: boolean, limits: Record<string, number>): Works {
  if (water > 0)
    return water < limits.culvert ? 'culvert' : 'bridge';
  if (h > limits.bridge)
    return 'bridge';
  if (h < -limits.tunnel)
    return 'tunnel';
  if (blocked && Math.abs(h) > 1 || Math.abs(h) > limits.wall)
    return 'wall';
  return 'road';
}
/** The cheapest mix along the whole road, where every change costs too, so that it does not change every few metres. */
export function optimise(types: Works[], depth: number[]) {
  const options: Works[][] = types.map((t, i) => t === 'culvert' || t === 'bridge' ? [t] : depth[i] < -9 ? ['wall', 'tunnel'] : depth[i] > 2 ? ['wall', 'bridge', 'road'] : ['road', 'wall']);
  return solve(options, (t, i) => {
    const h = Math.abs(depth[i]);
    return t === 'road' ? h * h + (types[i] === 'wall' ? 80 : 0) : t === 'wall' ? 14 + 2 * h : t === 'bridge' ? 42 : 52;
  }, (a, b) => a === b ? 0 : 180);
}
export const span = (l: number) => l < 16 ? 'slab' : l < 70 ? 'girder' : l < 150 ? 'arch' : l < 350 ? 'truss' : 'cable-stayed';
export function supports(m: Atlas, d: Design, g: Ground) {
  const near = index(m.features.filter(f => ['buildings', 'water', 'streets', 'railways'].includes(f.layer)), f => f.path, 150);
  const a = d.stations, r = rules(m).earth, depth = a.map(q => q.z - g.height(q.e, q.n));
  let cut = 0, fill = 0, reused = 0, stock = 0;
  const sources: Props[] = [];
  const types = a.map((q, i) => {
    const p: XY = [q.e, q.n], prev: XY = i ? [a[i - 1].e, a[i - 1].n] : p;
    let width = 0, blocked = false;
    for (const f of near([p], 50)) {
      const w = f.layer === 'water' ? f.p.widthM ?? 6 : 0;
      if (f.shape === 'Polygon' && inside(p, f.path) || f.path.some((b, j) => j && (hit(prev, p, f.path[j - 1], b) || dist(p, nearest(p, f.path[j - 1], b)) < (w ? w / 2 + 5 : 12 + Math.abs(depth[i]) * 2)))) {
        if (w) {
          width = w;
          sources[i] = { id: f.id, z: f.p.levelM ?? g.water?.(...p) ?? g.height(...p) };
        }
        else if (f.layer === 'railways')
          width = 100;
        else
          blocked = true;
      }
    }
    return support(depth[i], width, blocked, r);
  });
  const chosen = optimise(types, depth);
  let start = 0;
  for (let i = 0; i < a.length; i++) {
    const q = a[i], kind = chosen[i], z = depth[i];
    if (kind === 'bridge' || kind === 'tunnel')
      q.structure = kind;
    else {
      const volume = z * (q.widthM + Math.abs(z) * 1.5) * (i ? q.s - a[i - 1].s : 0);
      stock *= Math.exp(-(i ? q.s - a[i - 1].s : 0) / 2500);
      if (volume < 0) {
        cut -= volume;
        stock -= volume;
      }
      else {
        fill += volume;
        const use = Math.min(stock, volume);
        stock -= use;
        reused += use;
      }
    }
    if (chosen[i + 1] === kind)
      continue;
    const from = a[start].s, to = a[i + 1]?.s ?? q.s, river = sources.slice(start, i + 1).find(Boolean);
    if (kind === 'tunnel' && to - from < 150) {
      for (let j = start; j <= i; j++)
        a[j].structure = 'road';
    }
    else if (kind !== 'road')
      d.structures.push({ kind, from, to, over: river?.id, levelM: river?.z, above: depth[start] < 0, side: kind === "wall" ? 1 : 0 });
    start = i + 1;
  }
  d.notes.push({
    level: 'note', where: 'Earthworks', what: 'Cut, fill, nearby reuse in m³', why: [cut, fill, reused].map(Math.round).join(', ')
  });
}
export function inventory(d: Design, plan: Plan) {
  const water: Props = {}, walls: Props = {};
  plan.parts.forEach((rows, i) => {
    const id = plan.spec.legs[i].routeId, offset = rows[0].s;
    water[id] = [];
    walls[id] = [];
    for (const v of d.structures) {
      const from = Math.max(v.from, offset) - offset, to = Math.min(v.to, rows.at(-1)!.s) - offset;
      if (from >= to)
        continue;
      if (v.kind === 'wall')
        for (const side of [-1, 1])
          walls[id].push({ id: 'wall-' + from + '-' + side, name: 'Retaining wall', from, to, side, above: v.above ?? false });
      if (v.kind === 'bridge' && v.over)
        water[id].push({
          fromM: from, toM: to, name: v.over, waterFromM: from, waterToM: to, levelCGVD2013M: v.levelM, geoidM: 0, halfWidthM: 1, carveM: 0, tone: 'clear', status: 'modelled', evidence: span(to - from), clearSpanM: to - from
        });
    }
  });
  return { water, walls, defaultSpeed: d.stations[0].speedKmh };
}

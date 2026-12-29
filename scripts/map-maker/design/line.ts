import type { Atlas, Ground, XY } from '../types.ts';
import { dist, index, nearest, inside } from '../geometry.ts';
import { arcs } from './line-a.ts';
import { corridor } from './line-b.ts';
import { relax } from './line-c.ts';
import { rules, radius } from './rules.ts';
export function align(m: Atlas, g: Ground, path: XY[], mode: string, kind: string, speed: number, locked = new Set<string>()) {
  const r = rules(m), fixed = new Set([0, path.length - 1]);
  const near = index(m.features.filter(f => ['buildings', 'water', 'railways', 'places', 'crossings'].includes(f.layer)), f => f.path, 250);
  function cost(q: XY, i: number) {
    let score = dist(q, path[i]) * .08;
    for (const f of near([q], 20)) {
      if (f.shape === 'Polygon' && inside(q, f.path))
        score += f.layer === 'buildings' ? 1e6 : 100;
      if (f.layer === 'buildings' && f.path.some((a, j) => j && dist(q, nearest(q, f.path[j - 1], a)) < 14))
        score += 1e5;
      if (f.layer === 'water' || f.layer === 'railways')
        for (let j = 1; j < f.path.length; j++) {
          const a = f.path[j - 1], b = f.path[j];
          if (dist(q, nearest(q, a, b)) < 20) {
            const u = path[Math.max(i - 1, 0)], v = path[Math.min(i + 1, path.length - 1)];
            score += 30 * Math.abs((v[0] - u[0]) * (b[0] - a[0]) + (v[1] - u[1]) * (b[1] - a[1])) / (dist(a, b) * dist(u, v) || 1);
          }
        }
    }
    return score;
  }
  const options = path.map((p, i) => {
    const features = near([p], 100);
    if (locked.has(String(p)) || features.some(f => f.layer === 'crossings' && dist(p, f.path[0]) < 1))
      fixed.add(i);
    if (fixed.has(i))
      return [p];
    const a = path[i - 1], b = path[i + 1], h = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const limit = features.some(f => f.layer === 'buildings' && dist(f.path[0], p) < 80) ? 5 : r.shift[kind] ?? 20;
    return Array.from({ length: 17 }, (_, j): XY => [p[0] + Math.cos(h) * limit * (j - 8) / 8, p[1] - Math.sin(h) * limit * (j - 8) / 8]);
  });
  const chosen = mode === 'b' ? corridor(options, cost, g.height) : mode === 'c' ? relax(options, cost) : path;
  return arcs(chosen, fixed, radius(speed, r.bank));
}

import type { Design, Ground, Atlas, XY } from '../types.ts';
import type { Plan } from '../write-leg.ts';
import { span } from './support.ts';
import { inside, dist, index, nearest } from '../geometry.ts';
import type { Panel } from '../../../src/world/styles/route.ts';
export function panels(m: Atlas, d: Design, plan: Plan, g: Ground) {
  const near = index(m.features.filter(f => ['water', 'streets', 'roads', 'railways', 'buildings'].includes(f.layer) && f.id !== d.roadId), f => f.path);
  const result: Record<string, Panel[]> = {};
  plan.parts.forEach((a, i) => {
    const out = result[plan.spec.legs[i].routeId] = [] as Panel[], offset = a[0].s;
    let j = 0;
    for (const v of d.structures) {
      const length = v.to - v.from, kind = v.kind === 'bridge' ? span(length) : v.kind;
      const n = kind === 'culvert' ? 1 : Math.max(1, Math.ceil(length / 10));
      for (let k = 0; k < n; k++) {
        const s = v.from + length * k / n, t = s + length / n;
        if (t <= offset || s >= a.at(-1)!.s)
          continue;
        while (j + 1 < a.length && a[j + 1].s <= s)
          j++;
        const q = a[j], width = q.widthM / 2 + 1;
        const depth = (side: number) => {
          const p: XY = [q.e + Math.cos(q.heading) * width * side, q.n - Math.sin(q.heading) * width * side];
          if (near([p], 35).some(f => f.shape === 'Polygon' && inside(p, f.path) || f.path.some((b, i) => dist(p, i ? nearest(p, f.path[i - 1], b) : b) < 6 + (f.p.widthM ?? 12) / 2)))
            return 0;
          return q.z - g.height(...p);
        };
        out.push({
          kind, s: Math.max(0, s - offset), t: Math.min(a.at(-1)!.s, t) - offset, k, n, width, left: depth(-1), right: depth(1), rock: g.cover(q.e, q.n) === 'rock'
        });
      }
    }
  });
  return result;
}

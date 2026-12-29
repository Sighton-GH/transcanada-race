import type { XY } from '../types.ts';
import { mix, dist } from '../geometry.ts';
export function free(a: XY, b: XY, c: XY, penalty: (q: XY) => number) {
  let best = Infinity, out: XY[] = [];
  for (const x of [.25, .45, .65])
    for (const y of [.25, .45, .65]) {
      const p = mix(a, c, x), q = mix(b, c, y);
      const path = Array.from({ length: 41 }, (_, i) => {
        const t = i / 40, u = mix(p, q, t);
        return mix(mix(mix(a, p, t), u, t), mix(u, mix(q, b, t), t), t);
      });
      const cost = path.reduce((s, v, i) => s + penalty(v) + (i ? dist(path[i - 1], v) : 0) + (i > 0 && i < 40 ? dist(v, mix(path[i - 1], path[i + 1], .5)) * 50 : 0), 0);
      if (cost < best) {
        best = cost;
        out = path;
      }
    }
  return out;
}

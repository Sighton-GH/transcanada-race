import type { XY } from '../types.ts';
import { mix, dist } from '../geometry.ts';
// Fit a diamond in a quadrant, scoring intermediate contacts before choosing a flare.
export function template(a: XY, b: XY, corner: XY, penalty: (q: XY) => number) {
  const options = [.25, .45, .65].map(t => {
    const p = mix(a, corner, t), q = mix(b, corner, t);
    return [a, p, mix(p, q, .2), mix(p, q, .8), q, b];
  });
  const cost = (v: XY[]) => v.reduce((s, p, i) => s + penalty(p) + (i ? dist(p, v[i - 1]) : 0), 0);
  return options.sort((u, v) => cost(u) - cost(v))[0];
}

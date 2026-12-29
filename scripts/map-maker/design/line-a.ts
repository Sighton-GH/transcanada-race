import { dist, mix } from '../geometry.ts';
import type { XY } from '../types.ts';
// Integrate a symmetric linear curvature ramp, constant arc, then ramp down.
// Scale the resulting chord to land exactly at both tangent contacts.
export function arcs(path: XY[], fixed: Set<number>, radius: number) {
  return path.flatMap((p, i) => {
    if (!i || i === path.length - 1 || fixed.has(i))
      return [p];
    const a = path[i - 1], b = path[i + 1], h = Math.atan2(p[1] - a[1], p[0] - a[0]), delta = Math.atan2(b[1] - p[1], b[0] - p[0]) - h;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(angle) < .002)
      return [p];
    const len = Math.min(dist(a, p) * .46, dist(p, b) * .46, 1.3 * radius * Math.tan(Math.abs(angle) / 2));
    const first = mix(p, a, len / dist(a, p)), last = mix(p, b, len / dist(p, b)), n = Math.max(8, Math.ceil(len / 2));
    const points: XY[] = [first];
    let x = 0, y = 0;
    for (let j = 0; j < n; j++) {
      const t = (j + .5) / n, f = t < .25 ? 2 * t * t : t > .75 ? .75 - 2 * (1 - t) ** 2 : t - .125;
      x += Math.cos(h + angle * f / .75);
      y += Math.sin(h + angle * f / .75);
      points.push([x, y]);
    }
    const scale = dist(first, last) / Math.hypot(x, y);
    return points.map(([u, v], j): XY => !j ? first : j === n ? last : [first[0] + u * scale, first[1] + v * scale]);
  });
}

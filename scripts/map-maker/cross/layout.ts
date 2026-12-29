import { dist, mix } from '../geometry.ts';
import type { Feature, XY, Station } from '../types.ts';
export function circle(id: string, p: XY, r: number, z: number): Feature {
  const path: XY[] = Array.from({ length: 25 }, (_, i) => [p[0] + r * Math.cos(i * Math.PI / 12), p[1] + r * Math.sin(i * Math.PI / 12)]);
  path[24] = path[0];
  return {
    id, path, layer: 'streets', shape: 'LineString', p: { highway: 'secondary', junction: 'roundabout', maxspeed: '25', oneway: 'yes', widthM: 6, heights: path.map(() => z) }
  };
}
export function frontage(a: Station[], i: number, s: number, side: number) {
  const path: XY[] = [];
  for (let k = i - 1; k >= 0 && a[k].s > s; k--) {
    const q = a[k], offset = side * Math.max(26, q.widthM / 2 + 14);
    path.push([q.e + offset * Math.cos(q.heading), q.n - offset * Math.sin(q.heading)]);
  }
  return path;
}
// A three-quarter turn, tangent to the approach, with a radius for a low speed ramp.
export function loop(a: XY, b: XY, p: XY, r: number) {
  const d = dist(a, p) || 1, u = mix(p, a, Math.min(.7, 2.6 * r / d)), x = (p[0] - a[0]) / d, y = (p[1] - a[1]) / d;
  const sign = Math.sign((b[1] - p[1]) * x - (b[0] - p[0]) * y) || 1;
  const arc: XY[] = Array.from({ length: 37 }, (_, i) => {
    const t = i * Math.PI / 24, l = r * Math.sin(t), w = sign * r * (1 - Math.cos(t));
    return [u[0] + l * x - w * y, u[1] + l * y + w * x];
  });
  return [a, ...arc, b];
}
export function rampProfile(path: XY[], start: number, end: number) {
  let s = 0;
  const offset = path.map((p, i) => s += i ? dist(p, path[i - 1]) : 0);
  return offset.map(u => { const t = u / (s || 1); return start + (end - start) * t * t * (3 - 2 * t); });
}

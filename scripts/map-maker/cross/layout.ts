import { dist } from '../geometry.ts';
import { second, within } from '../design/smooth.ts';
import type { Feature, XY, Station } from '../types.ts';
export function circle(id: string, p: XY, r: number, z: number): Feature {
  const path: XY[] = Array.from({ length: 25 }, (_, i) => [p[0] + r * Math.cos(i * Math.PI / 12), p[1] + r * Math.sin(i * Math.PI / 12)]);
  path[24] = path[0];
  return {
    id, path, layer: 'streets', shape: 'LineString', p: { highway: 'secondary', junction: 'roundabout', maxspeed: '25', oneway: 'yes', widthM: 6, heights: path.map(() => z) }
  };
}
/** The way beside the made road from one station to another, this far to its side. */
export function frontage(a: Station[], from: number, to: number, off: number) {
  const path: XY[] = [], step = Math.sign(to - from) * 3;
  for (let k = from + step; step && (to - k) * step > 0; k += step)
    path.push([a[k].e + off * Math.cos(a[k].heading), a[k].n - off * Math.sin(a[k].heading)]);
  return path;
}
export function rampProfile(path: XY[], start: number, end: number) {
  let s = 0;
  const offset = path.map((p, i) => s += i ? dist(p, path[i - 1]) : 0);
  return offset.map(u => { const t = u / (s || 1); return start + (end - start) * t * t * (3 - 2 * t); });
}
export interface Pin { node: number; z: number; flat: number }
/**
 * The heights of a side road: on the ground, smooth, no steeper than a car takes at ease, and level where it crosses the
 * made road or passes over it. `flat` is how far to either side of a crossing it holds that level.
 */
export function sideLevels(path: XY[], ground: (p: XY) => number, pins: Pin[], grade: number) {
  const s = [0];
  for (let i = 1; i < path.length; i++)
    s.push(s[i - 1] + dist(path[i - 1], path[i]));
  const total = s.at(-1)!, n = Math.max(4, Math.ceil(total / 8) + 1), step = total / (n - 1), lo = new Float64Array(n).fill(-1e5), hi = new Float64Array(n).fill(1e5), goal: number[] = [];
  for (let k = 0, i = 1; k < n; k++) {
    while (i < path.length - 1 && s[i] < k * step)
      i++;
    const t = (k * step - s[i - 1]) / (s[i] - s[i - 1] || 1);
    goal.push(ground([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t]) + .1);
    for (const pin of pins)
      if (Math.abs(k * step - s[pin.node]) <= Math.max(pin.flat, step * .5))
        lo[k] = hi[k] = goal[k] = pin.z;
  }
  const slope = new Float64Array(n - 1).fill(grade * step), bend = new Float64Array(n - 2).fill(step * step / 220);
  const z = within(n, [{ row: [1], weight: () => .2, goal: i => goal[i] }, { row: second, weight: () => .15 / bend[0] ** 2 }], [
    { row: [1], lo, hi, rho: 1 }, { row: [-1, 1], lo: slope.map(v => -v), hi: slope, rho: 1.5 / slope[0] ** 2 }, { row: second, lo: bend.map(v => -v), hi: bend, rho: .6 / bend[0] ** 2 }
  ], 500, goal);
  return s.map(v => { const k = Math.min(n - 2, Math.floor(v / step)), t = v / step - k; return z[k] + (z[k + 1] - z[k]) * t; });
}

import type { XY, Grid } from './types.ts';
export const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const clamp = (x: number, l = 0, h = 1) => Math.max(l, Math.min(h, x));
export function nearest(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return mix(a, b, clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
}
export function hit(a: XY, b: XY, c: XY, d: XY) {
  const x = b[0] - a[0], y = b[1] - a[1], u = d[0] - c[0], v = d[1] - c[1], den = x * v - y * u;
  if (!den)
    return;
  const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / den, r = ((c[0] - a[0]) * y - (c[1] - a[1]) * x) / den;
  if (t >= 0 && t <= 1 && r >= 0 && r <= 1)
    return mix(a, b, t);
}
/** The sides of a long outline, sorted into strips from south to north, so that a place is held against a few of them only. */
const strips = new WeakMap<XY[], { low: number; tall: number; sides: number[][] }>();
export function inside([x, y]: XY, path: XY[]) {
  let yes = false;
  const cross = (i: number) => {
    const [a, b] = path[i], [c, d] = path[i ? i - 1 : path.length - 1];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a)
      yes = !yes;
  };
  if (path.length < 48) {
    for (let i = 0; i < path.length; i++)
      cross(i);
    return yes;
  }
  let s = strips.get(path);
  if (!s) {
    let low = Infinity, high = -Infinity;
    for (const p of path) {
      low = Math.min(low, p[1]);
      high = Math.max(high, p[1]);
    }
    const n = Math.min(2000, path.length >> 1), tall = (high - low) / n || 1, sides = Array.from({ length: n + 1 }, () => [] as number[]);
    path.forEach((p, i) => {
      const q = path[i ? i - 1 : path.length - 1];
      for (let k = Math.floor((Math.min(p[1], q[1]) - low) / tall); k <= Math.floor((Math.max(p[1], q[1]) - low) / tall); k++)
        sides[Math.min(k, n)].push(i);
    });
    s = { low, tall, sides };
    strips.set(path, s);
  }
  for (const i of s.sides[Math.floor((y - s.low) / s.tall)] ?? [])
    cross(i);
  return yes;
}
export function sample(g: Grid, x: number, y: number, category = false) {
  const u = (x - g.west) / g.cell, v = (g.north - y) / (g.dy ?? g.cell);
  if (u < -.5 || v < -.5 || u > g.cols - .5 || v > g.rows - .5)
    return NaN;
  const val = (i: number, j: number) => { const n = g.values[clamp(i, 0, g.cols - 1) + clamp(j, 0, g.rows - 1) * g.cols]; return n === g.nodata ? NaN : n; };
  if (category)
    return val(Math.round(u), Math.round(v));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const lerp = (p: number, q: number, t: number) => t === 0 ? p : p + (q - p) * t;
  return lerp(lerp(val(i, j), val(i + 1, j), a), lerp(val(i, j + 1), val(i + 1, j + 1), a), b);
}
// Index bounding boxes, keeping huge polygons out of the cell lists.
export function index<T>(items: T[], points: (v: T) => XY[], size = 80) {
  const cells = new Map<string, T[]>(), large: T[] = [];
  function visit(path: XY[], pad: number, fn: (key: string) => void) {
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const [x, y] of path) {
      l = Math.min(l, x);
      r = Math.max(r, x);
      b = Math.min(b, y);
      t = Math.max(t, y);
    }
    if ((r - l + 2 * pad + size) * (t - b + 2 * pad + size) > 4096 * size * size)
      return false;
    for (let i = Math.floor((l - pad) / size); i <= Math.floor((r + pad) / size); i++)
      for (let j = Math.floor((b - pad) / size); j <= Math.floor((t + pad) / size); j++)
        fn(i + ',' + j);
    return true;
  }
  for (const v of items)
    if (!visit(points(v), 0, k => { if (!cells.has(k))
      cells.set(k, []); cells.get(k)!.push(v); }))
      large.push(v);
  return (path: XY[], pad = 0) => { const set = new Set(large); return visit(path, pad, k => cells.get(k)?.forEach(v => set.add(v))) ? [...set] : items; };
}

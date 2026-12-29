import type { XY, Ground, Feature } from '../types.ts';
import { mix, dist, index, nearest } from '../geometry.ts';
// Pool adjacent violators to minimise squared changes under a downstream fall constraint.
export function downstream(values: number[]) {
  const blocks: {
    sum: number;
    n: number;
  }[] = [];
  for (const value of values) {
    blocks.push({ sum: value, n: 1 });
    while (blocks.length > 1) {
      const a = blocks.at(-2)!, b = blocks.at(-1)!;
      if (a.sum / a.n >= b.sum / b.n)
        break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  }
  return blocks.flatMap(b => Array<number>(b.n).fill(b.sum / b.n));
}
export function levels(f: Feature, g: Ground) {
  const path: XY[] = [f.path[0]];
  for (let i = 1; i < f.path.length; i++) {
    const a = f.path[i - 1], b = f.path[i], n = Math.ceil(dist(a, b) / 40);
    for (let j = 1; j <= n; j++)
      path.push(mix(a, b, j / n));
  }
  const heights = path.map(p => g.height(...p));
  // Water goes through a rise in a cut of its own rather than over the land on a bank.
  let most = Infinity;
  const fitted = downstream(heights.map(h => f.p.levelM ?? h)).map((h, i) => most = Math.min(most, h, f.p.levelM ?? heights[i] - .3));
  const tolerance = f.p.maxLevelChangeM ?? 5;
  const misses = heights.filter((h, i) => Math.abs(h - fitted[i]) > tolerance).length;
  return { path, fitted, misses, tolerance };
}
/** Where two rivers touch, their water has one level: the lower of the two, and downstream of there neither rises again. */
export function confluences(rivers: { path: XY[]; fitted: number[]; width: number }[]) {
  const parts = rivers.flatMap((r, k) => r.path.slice(1).map((b, i) => ({ a: r.path[i], b, k, i }))), near = index(parts, v => [v.a, v.b], 200), meet: [number, number, number, number][] = [];
  for (const [k, r] of rivers.entries())
    for (const [i, p] of r.path.entries())
      for (const v of near([p], r.width / 2 + 200))
        if (v.k !== k && dist(p, nearest(p, v.a, v.b)) < (r.width + rivers[v.k].width) / 2)
          meet.push([k, i, v.k, dist(p, v.a) < dist(p, v.b) ? v.i : v.i + 1]);
  const lower = (k: number, i: number, level: number) => {
    const f = rivers[k].fitted;
    let changed = false;
    for (let j = i; j < f.length && f[j] > level + .001; j++) {
      f[j] = level;
      changed = true;
    }
    return changed;
  };
  for (let round = 0, changed = true; changed && round < 50; round++) {
    changed = false;
    for (const [k, i, l, j] of meet) {
      const level = Math.min(rivers[k].fitted[i], rivers[l].fitted[j]);
      changed = lower(k, i, level) || changed;
      changed = lower(l, j, level) || changed;
    }
  }
}

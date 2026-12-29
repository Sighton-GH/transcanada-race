import { dist, mix, nearest, index } from '../geometry.ts';
import type { XY } from '../types.ts';
// Uniform arc length keeps short tangent contacts from producing spikes in the second derivative.
export function uniform(path: XY[], pins: Set<string>, spacing = 10) {
  const out = [path[0]];
  let first = 0;
  for (let end = 1; end < path.length; end++) {
    if (end !== path.length - 1 && !pins.has(String(path[end])))
      continue;
    const length = [0];
    for (let i = first + 1; i <= end; i++)
      length.push(length.at(-1)! + dist(path[i - 1], path[i]));
    const total = length.at(-1)!, count = Math.ceil(total / spacing);
    let j = 1;
    for (let i = 1; i < count; i++) {
      const target = i * total / count;
      while (length[j] < target)
        j++;
      out.push(mix(path[first + j - 1], path[first + j], (target - length[j - 1]) / (length[j] - length[j - 1])));
    }
    if (total)
      out.push(path[end]);
    first = end;
  }
  return out;
}
export function distanceTo(path: XY[]) {
  const segments = path.slice(1).map((b, i) => ({ a: path[i], b }));
  const near = index(segments, v => [v.a, v.b], 300);
  return (p: XY) => {
    let best = Infinity;
    function scan(list: typeof segments) {
      for (const { a, b } of list)
        best = Math.min(best, dist(p, nearest(p, a, b)));
    }
    scan(near([p], 200));
    if (best > 200)
      scan(segments);
    return best;
  };
}
export function pinned(path: XY[], marks: XY[]) {
  const near = index(marks, p => [p]);
  return path.flatMap((p, i) => {
    if (!i)
      return [p];
    const a = path[i - 1];
    const mid = near([a, p], 1).filter(q => dist(q, nearest(q, a, p)) < .25 && dist(a, q) > .5 && dist(p, q) > .5);
    return [...mid.sort((q, r) => dist(a, q) - dist(a, r)).filter((v, j, arr) => !j || dist(v, arr[j - 1]) > .05), p];
  });
}

import type { Atlas, XY, Feature, Note } from './types.ts';
import { dist, mix, sample } from './geometry.ts';
// Probe both sides at a fraction of the smallest grid cell.
export function swath(m: Atlas, f: Feature) {
  const gap = Math.max(1, Math.min(30, ...m.grids.map(g => g.cell / 2)));
  const result: Note[] = [];
  let s = 0;
  for (let i = 1; i < f.path.length; i++) {
    const a = f.path[i - 1], b = f.path[i], length = dist(a, b), count = Math.ceil(length / gap);
    if (count > 2000000)
      continue;
    const dx = (b[1] - a[1]) / length, dy = (a[0] - b[0]) / length;
    const width = (f.p.widthM ?? 7.4 * (f.p.lanesEachWay ?? 1)) / 2 + 1.8;
    let missing = 0, first = 0;
    for (let j = 0; j <= count && length; j++) {
      const [x, y] = mix(a, b, j / count);
      for (const t of [-width, 0, width]) {
        if (!m.grids.some(g => Number.isFinite(sample(g, x + t * dx, y + t * dy)))) {
          if (!missing)
            first = s + length * j / count;
          missing++;
        }
      }
    }
    if (missing)
      result.push({
        level: 'stop', where: f.id + ' km ' + (first / 1000).toFixed(3), what: missing + ' missing pavement heights', why: 'Extend ground across both shoulders'
      });
    s += length;
  }
  return result;
}
// Enumerate grid boundaries, then check one point in every interval.
// Bilinear interpolation uses the same four heights inside each such interval.
export function traverse(m: Atlas, f: Feature) {
  const result: Note[] = [];
  let s = 0;
  for (let i = 1; i < f.path.length; i++) {
    const a = f.path[i - 1], b = f.path[i], len = dist(a, b), cuts = new Set([0, 1]);
    for (const g of m.grids) {
      const axis = (k: 0 | 1, origin: number, step: number, n: number) => {
        const u = (a[k] - origin) / step, v = (b[k] - origin) / step;
        if (u === v)
          return;
        function add(j: number) {
          const t = (j - u) / (v - u);
          if (t > 0 && t < 1)
            cuts.add(t);
        }
        add(-.5);
        add(n - .5);
        for (let j = Math.max(0, Math.ceil(Math.min(u, v))); j <= Math.min(n - 1, Math.max(u, v)); j++)
          add(j);
      };
      axis(0, g.west, g.cell, g.cols);
      axis(1, g.north, -(g.dy ?? g.cell), g.rows);
    }
    const order = [...cuts].sort((x, y) => x - y);
    for (let j = 1; j < order.length; j++) {
      const p: XY = mix(a, b, (order[j - 1] + order[j]) / 2);
      if (!m.grids.some(g => Number.isFinite(sample(g, ...p)))) {
        result.push({
          level: 'stop', where: f.id + ' km ' + ((s + len * order[j - 1]) / 1000).toFixed(4), what: (len * (order[j] - order[j - 1])).toFixed(2) + ' m without ground', why: 'Fill missing grid cells or join the edges'
        });
        break;
      }
    }
    s += len;
  }
  return result;
}
// Sweep every grid interval along multiple longitudinal traces. The outer traces
// include shoulders. Interior spacing is bounded by half the finest grid pitch.
export function envelope(m: Atlas, f: Feature) {
  const notes: Note[] = [];
  const half = (f.p.widthM ?? 7.4 * (f.p.lanesEachWay ?? 1)) / 2 + 1.8;
  if (!Number.isFinite(half) || half <= 0 || half > 60)
    return notes;
  const pitch = Math.min(5, ...m.grids.map(g => Math.min(g.cell, g.dy ?? g.cell)));
  const n = Math.min(32, Math.max(1, Math.ceil(half / Math.max(.1, pitch * .5))));
  let s = 0;
  for (let i = 1; i < f.path.length; i++) {
    const a = f.path[i - 1], b = f.path[i], len = dist(a, b);
    if (!len)
      continue;
    const dx = (b[1] - a[1]) / len, dy = (a[0] - b[0]) / len;
    for (let j = -n; j <= n; j++) {
      const t = half * j / n;
      const path: XY[] = [[a[0] + dx * t, a[1] + dy * t], [b[0] + dx * t, b[1] + dy * t]];
      const failure = traverse(m, { ...f, path })[0];
      if (failure) {
        const offset = Number(failure.where.split(' km ').at(-1));
        notes.push({ ...failure, where: f.id + ' km ' + (s / 1000 + offset).toFixed(4), what: failure.what + ' at lateral ' + t.toFixed(1) + ' m' });
        break;
      }
    }
    s += len;
  }
  return notes;
}

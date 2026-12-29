import { clamp, dist, mix, sample } from '../geometry.ts';
import { spline } from './spline.ts';
import type { Atlas, Ground, XY } from '../types.ts';
const STEP = 32, BLOCK = 32, REACH = 4000, ROUNDS = 10;
const smooth = (t: number) => t * t * (3 - 2 * t);
const random = (i: number, j: number, seed: number) => {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 2 ** 32 * 2 - 1;
};
export function noise(x: number, y: number, size: number, seed: number) {
  const u = Math.floor(x / size), v = Math.floor(y / size), s = smooth(x / size - u), t = smooth(y / size - v);
  const a = random(u, v, seed), b = random(u + 1, v, seed), c = random(u, v + 1, seed), d = random(u + 1, v + 1, seed);
  return a + (b - a) * s + (c + (d - c) * s - a - (b - a) * s) * t;
}
/**
 * What running water has made of the land between the given heights: side valleys that join and grow towards the mapped
 * rivers and the sea, with ridges between them. Rain runs over the land near the road, each stream cuts in by its
 * water and its fall, and slopes creep. What this changes at the given heights themselves is taken out again, so they
 * hold. Flat land stays flat, since water without a fall cuts nothing.
 */
export function valleys(m: Atlas, base: Ground, level: (p: XY) => number | undefined, sea: (p: XY) => boolean) {
  const roads = m.features.filter(f => f.layer === 'roads' && (m.meta.build ?? []).some((b: { road: string }) => b.road === f.id)), seed = m.meta.seed ?? 1;
  // The land within reach of the road, in blocks, numbered in one order whatever is asked first.
  const wide = STEP * BLOCK, blocks = new Set<string>(), around = Math.ceil(REACH / wide);
  for (const f of roads)
    for (let i = 1; i < f.path.length; i++) {
      const a = f.path[i - 1], b = f.path[i], n = Math.max(1, Math.ceil(dist(a, b) / wide));
      for (let k = 0; k <= n; k++) {
        const [x, y] = mix(a, b, k / n), u = Math.floor(x / wide), v = Math.floor(y / wide);
        for (let p = -around; p <= around; p++)
          for (let q = -around; q <= around; q++)
            blocks.add((u + p) + ',' + (v + q));
      }
    }
  const order = [...blocks].map(k => k.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]), start = new Map(order.map((k, i) => [k[0] * 1e6 + k[1], i * BLOCK * BLOCK]));
  const n = order.length * BLOCK * BLOCK, find = (i: number, j: number) => {
    const u = Math.floor(i / BLOCK), v = Math.floor(j / BLOCK), s = start.get(u * 1e6 + v);
    return s === undefined ? -1 : s + i - u * BLOCK + (j - v * BLOCK) * BLOCK;
  };
  const z = new Float32Array(n), first = new Float32Array(n), fixed = new Uint8Array(n), beside = new Int32Array(n * 8), room = new Float32Array(n);
  const ways = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  let coarse = false;
  order.forEach(([u, v], block) => {
    for (let k = 0; k < BLOCK * BLOCK; k++) {
      const c = block * BLOCK * BLOCK + k, i = u * BLOCK + k % BLOCK, j = v * BLOCK + Math.floor(k / BLOCK), p: XY = [i * STEP, j * STEP], h = base.height(...p), cell = base.cellM(...p);
      let edge = false;
      ways.forEach(([a, b], w) => {
        const o = beside[c * 8 + w] = find(i + a, j + b);
        edge ||= o < 0;
      });
      const water = level(p);
      first[c] = water ?? h;
      // Land that is given in fine detail already has its valleys.
      room[c] = Number.isFinite(cell) ? clamp((cell - 50) / 150) : 0;
      coarse ||= room[c] > 0;
      fixed[c] = water !== undefined || edge || !Number.isFinite(cell) || sea(p) ? 1 : 0;
    }
  });
  if (!coarse || !n)
    return () => 0;
  // Towards the rim of this land the change dies away, so that it ends without a step.
  const rim = new Uint8Array(n).fill(16);
  let row = [...beside.keys()].filter(i => beside[i] < 0).map(i => i >> 3);
  for (let far = 0; far < 16; far++) {
    const next: number[] = [];
    for (const c of row)
      if (rim[c] > far) {
        rim[c] = far;
        room[c] *= far / 16;
        for (let w = 0; w < 4; w++)
          if (beside[c * 8 + w] >= 0)
            next.push(beside[c * 8 + w]);
      }
    row = next;
  }
  // Uneven ground to begin with, by the relief round each place: water finds a winding way through it.
  order.forEach(([u, v], block) => {
    for (let k = 0; k < BLOCK * BLOCK; k++) {
      const c = block * BLOCK * BLOCK + k, x = (u * BLOCK + k % BLOCK) * STEP, y = (v * BLOCK + Math.floor(k / BLOCK)) * STEP;
      let low = first[c], high = low;
      for (let w = 0; w < 4; w++) {
        const h = beside[c * 8 + w] < 0 ? first[c] : first[beside[c * 8 + w]];
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
      const rough = Math.min(40, (high - low) * 3);
      z[c] = fixed[c] ? first[c] : first[c] + rough * (noise(x, y, 410, seed) * .5 + noise(x, y, 170, seed + 1) * .32 + noise(x, y, 70, seed + 2) * .18);
    }
  });
  const fill = new Float32Array(n), parent = new Int32Array(n), rain = new Float32Array(n), sorted = new Int32Array(n), heap = new Int32Array(n), creep = new Float32Array(n);
  for (let round = 0; round < ROUNDS; round++) {
    // From the rivers, the sea and the edge inwards, always over the lowest saddle: every place gets a way out.
    fill.fill(Infinity);
    let size = 0, count = 0;
    const push = (c: number, h: number, from: number) => {
      fill[c] = h;
      parent[c] = from;
      let k = size++;
      while (k) {
        const up = (k - 1) >> 1, o = heap[up];
        if (fill[o] < h || fill[o] === h && o < c)
          break;
        heap[k] = o;
        k = up;
      }
      heap[k] = c;
    };
    for (let c = 0; c < n; c++)
      if (fixed[c])
        push(c, z[c], -1);
    while (size) {
      const c = heap[0], last = heap[--size], h = fill[last];
      let k = 0;
      for (;;) {
        let o = 2 * k + 1;
        if (o >= size)
          break;
        if (o + 1 < size && (fill[heap[o + 1]] < fill[heap[o]] || fill[heap[o + 1]] === fill[heap[o]] && heap[o + 1] < heap[o]))
          o++;
        if (h < fill[heap[o]] || h === fill[heap[o]] && last < heap[o])
          break;
        heap[k] = heap[o];
        k = o;
      }
      heap[k] = last;
      sorted[count++] = c;
      for (let w = 0; w < 8; w++) {
        const o = beside[c * 8 + w];
        if (o >= 0 && fill[o] === Infinity)
          push(o, Math.max(z[o], fill[c] + 1e-3), c);
      }
    }
    rain.fill(1);
    for (let k = count - 1; k >= 0; k--) {
      const c = sorted[k];
      if (parent[c] < 0)
        continue;
      let best = 0;
      for (let w = 0; w < 8; w++) {
        const o = beside[c * 8 + w];
        if (o < 0)
          continue;
        // A little chance in each fall keeps streams from running along the rows of the grid.
        const fall = (z[c] - z[o]) / ((w < 4 ? 1 : Math.SQRT2) * (1 + .45 * random(c, w, seed + 7)));
        if (fall > best && fill[o] < fill[c]) {
          best = fall;
          parent[c] = o;
        }
      }
      rain[parent[c]] += rain[c];
    }
    for (let k = 0; k < count; k++) {
      const c = sorted[k], to = parent[c];
      if (to < 0 || fixed[c])
        continue;
      const cut = .02 * Math.sqrt(rain[c]);
      z[c] = (z[c] + cut * z[to]) / (1 + cut);
    }
    for (let c = 0; c < n; c++) {
      let sum = 0;
      if (!fixed[c])
        for (let w = 0; w < 4; w++)
          sum += z[beside[c * 8 + w]] - z[c];
      creep[c] = sum;
    }
    for (let c = 0; c < n; c++)
      z[c] += .06 * creep[c];
  }
  // One stream is a chain of steps on this grid: rounded off, corner to corner as well as along it.
  creep.set(z);
  for (let c = 0; c < n; c++)
    if (!fixed[c]) {
      let sum = 4 * creep[c];
      for (let w = 0; w < 8; w++)
        sum += creep[beside[c * 8 + w]] * (w < 4 ? 2 : 1);
      z[c] = sum / 16;
    }
  for (let c = 0; c < n; c++)
    z[c] -= first[c];
  const read = (x: number, y: number) => {
    // Quadratic pieces, so that the slope of the land changes without a crease at the steps.
    const p = Math.round(x / STEP), q = Math.round(y / STEP), a = x / STEP - p, b = y / STEP - q;
    const wide = [(.5 - a) ** 2 / 2, .75 - a * a, (.5 + a) ** 2 / 2], high = [(.5 - b) ** 2 / 2, .75 - b * b, (.5 + b) ** 2 / 2];
    let sum = 0;
    for (let f = 0; f < 3; f++)
      for (let e = 0; e < 3; e++) {
        const c = find(p + e - 1, q + f - 1);
        if (c >= 0)
          sum += wide[e] * high[f] * z[c] * room[c];
      }
    return sum;
  };
  const changes = m.grids.map(g => ({
    ...g, nodata: undefined, values: Float32Array.from(g.values, (_, i) => read(g.west + i % g.cols * g.cell, g.north - Math.floor(i / g.cols) * (g.dy ?? g.cell)))
  }));
  return (x: number, y: number) => {
    const change = read(x, y), cell = base.cellM(x, y), g = changes.find(v => v.cell === cell && Number.isFinite(sample(v, x, y)));
    return change - (g ? spline(g, x, y, false) : 0);
  };
}

import { clamp, dist, mix, nearest, index, inside } from '../geometry.ts';
import type { Atlas, Ground, XY } from '../types.ts';
interface Edge {
  a: XY;
  b: XY;
  flow: number;
  drop: number;
}
// A multi-source priority flood labels the lowest saddle leading to a mapped
// channel. Each parent has already been visited, including in flat depressions.
export function watershed(m: Atlas, base: Ground) {
  const rivers = m.features.filter(f => f.layer === 'water' && f.shape === 'LineString');
  if (!rivers.length)
    return () => 0;
  let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;
  for (const g of m.grids) {
    west = Math.min(west, g.west);
    east = Math.max(east, g.west + (g.cols - 1) * g.cell);
    north = Math.max(north, g.north);
    south = Math.min(south, g.north - (g.rows - 1) * (g.dy ?? g.cell));
  }
  const step = Math.max(64, Math.ceil(Math.sqrt((east - west + 64) * (north - south + 64) / 150000)), Math.ceil(Math.max(east - west, north - south) / 10000));
  const w = Math.ceil((east - west) / step) + 1, h = Math.ceil((north - south) / step) + 1, n = w * h;
  const at = (i: number): XY => [west + i % w * step, south + Math.floor(i / w) * step];
  const height = Float64Array.from({ length: n }, (_, i) => base.height(...at(i)));
  const fill = new Float64Array(n).fill(Infinity), parent = new Int32Array(n).fill(-1), flow = new Uint32Array(n).fill(1);
  const heap: number[] = [], order: number[] = [];
  function less(a: number, b: number) { return fill[a] < fill[b] || fill[a] === fill[b] && a < b; }
  function push(i: number, z: number, p: number) {
    if (Number.isFinite(fill[i]))
      return;
    fill[i] = z;
    parent[i] = p;
    let k = heap.length;
    heap.push(i);
    while (k > 0) {
      const j = (k - 1) >> 1;
      if (!less(i, heap[j]))
        break;
      heap[k] = heap[j];
      k = j;
    }
    heap[k] = i;
  }
  for (const river of rivers)
    for (let i = 1; i < river.path.length; i++) {
      const a = river.path[i - 1], b = river.path[i], count = Math.max(1, Math.ceil(dist(a, b) * 2 / step));
      for (let j = 0; j <= count; j++) {
        const [x, y] = mix(a, b, j / count), u = Math.round((x - west) / step), v = Math.round((y - south) / step);
        if (u >= 0 && v >= 0 && u < w && v < h)
          push(u + w * v, height[u + w * v], -1);
      }
    }
  while (heap.length) {
    const i = heap[0], last = heap.pop()!;
    order.push(i);
    if (heap.length) {
      let k = 0;
      while (k * 2 + 1 < heap.length) {
        let j = k * 2 + 1;
        if (j + 1 < heap.length && less(heap[j + 1], heap[j]))
          j++;
        if (!less(heap[j], last))
          break;
        heap[k] = heap[j];
        k = j;
      }
      heap[k] = last;
    }
    for (let v = -1; v <= 1; v++)
      for (let u = -1; u <= 1; u++) {
        const j = i + u + v * w;
        if (i % w + u < 0 || i % w + u >= w || j < 0 || j >= n || Number.isFinite(fill[j]))
          continue;
        push(j, Math.max(height[j], fill[i] + .0001), i);
      }
  }
  const edges: Edge[] = [];
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k], j = parent[i];
    if (j < 0)
      continue;
    flow[j] += flow[i];
    if (flow[i] < 3 || fill[i] - height[i] > 5)
      continue;
    edges.push({ a: at(i), b: at(j), flow: flow[i], drop: (fill[i] - fill[j]) / step });
  }
  const near = index(edges, e => [e.a, e.b], step * 2);
  return (p: XY) => {
    let cut = 0;
    for (const e of near([p], step)) {
      const d = dist(p, nearest(p, e.a, e.b)), width = Math.min(step * .45, 4 + Math.sqrt(e.flow) * 3);
      const depth = Math.min(4, Math.log1p(e.flow) * (.06 + Math.min(.6, e.drop * 3)));
      cut = Math.max(cut, depth * clamp(1 - d / width) ** 2);
    }
    return -cut;
  };
}
// A connected sea mask prevents inland below-sea-level depressions becoming ocean.
export function ocean(m: Atlas) {
  const coast = m.features.filter(f => f.layer === 'coast' && f.shape === 'Polygon');
  const land = coast.filter(f => f.p.kind === 'land'), sea = coast.filter(f => f.p.kind === 'sea');
  const masks = m.grids.map(g => {
    if (coast.length)
      return null;
    const bits = new Uint8Array(g.values.length), queue: number[] = [];
    function visit(i: number) { if (!bits[i] && g.values[i] <= 0 && g.values[i] !== g.nodata) {
      bits[i] = 1;
      queue.push(i);
    } }
    for (let j = 0; j < g.rows; j++) {
      visit(j * g.cols);
      visit((j + 1) * g.cols - 1);
    }
    for (let i = 0; i < g.cols; i++) {
      visit(i);
      visit(i + g.cols * (g.rows - 1));
    }
    while (queue.length) {
      const i = queue.pop()!;
      if (i % g.cols)
        visit(i - 1);
      if (i % g.cols < g.cols - 1)
        visit(i + 1);
      if (i >= g.cols)
        visit(i - g.cols);
      if (i + g.cols < bits.length)
        visit(i + g.cols);
    }
    return bits;
  });
  return (p: XY) => {
    const within = (f: typeof coast[number]) => inside(p, f.path) && !f.holes?.some(r => inside(p, r));
    if (coast.length)
      return sea.some(within) || land.length > 0 && !land.some(within);
    for (const [i, g] of m.grids.entries()) {
      const u = Math.round((p[0] - g.west) / g.cell), v = Math.round((g.north - p[1]) / (g.dy ?? g.cell));
      if (u >= 0 && v >= 0 && u < g.cols && v < g.rows)
        return !!masks[i]?.[v * g.cols + u];
    }
    return false;
  };
}

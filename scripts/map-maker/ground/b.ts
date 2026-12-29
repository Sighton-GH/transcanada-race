import type { Ground } from '../types.ts';
// A four-cell halo contains every upstream path of four iterations.
export function erosion(base: Ground) {
  const blocks = new Map<string, Float32Array>(), step = 20, n = 32;
  function value(x: number, y: number) {
    const u = Math.floor(x / n) * n, v = Math.floor(y / n) * n, k = u + ',' + v;
    let result = blocks.get(k);
    if (!result) {
      const w = n + 10, h = Float64Array.from({ length: w * w }, (_, i) => base.height((u + i % w - 5) * step, (v + Math.floor(i / w) - 5) * step));
      let flow = new Float32Array(h.length).fill(1);
      result = new Float32Array(n * n);
      for (let pass = 0; pass < 4; pass++) {
        const next = new Float32Array(h.length).fill(1);
        for (let j = 1; j < w - 1; j++)
          for (let i = 1; i < w - 1; i++) {
            const a = i + j * w;
            let b = a;
            for (const c of [a - 1, a + 1, a + w, a - w])
              if (h[c] < h[b])
                b = c;
            if (a !== b)
              next[b] += flow[a];
            if (pass === 3 && i >= 5 && j >= 5 && i < n + 5 && j < n + 5)
              result[i - 5 + (j - 5) * n] = -Math.min(2, Math.log(flow[a]) * (h[a] - h[b]) * .1);
          }
        flow = next;
      }
      if (blocks.size >= 128)
        blocks.delete(blocks.keys().next().value!);
      blocks.set(k, result);
    }
    return result[x - u + (y - v) * n];
  }
  return (x: number, y: number) => {
    const a = Math.floor(x / step), b = Math.floor(y / step), s = x / step - a, t = y / step - b;
    return (1 - t) * ((1 - s) * value(a, b) + s * value(a + 1, b)) + t * ((1 - s) * value(a, b + 1) + s * value(a + 1, b + 1));
  };
}

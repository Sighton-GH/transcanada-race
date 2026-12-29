import type { XY } from '../types.ts';
import { noise } from '../ground/valleys.ts';
export interface Street { path: XY[]; main: boolean; width?: number }
export interface Site {
  /** Half the town's size, metres. */
  radius: number;
  /** A place in the town, metres along and beside its main street, on the map. */
  place(u: number, v: number): XY;
  /** Whether a street may run here: dry, not too steep, within the town's outline. */
  free(p: XY): boolean;
  /** Whether a street may run from one place to the next: a motorway or river in between stops it. */
  open(a: XY, b: XY): boolean;
  height(p: XY): number;
  /** The road itself is the main street. */
  onRoad: boolean;
  seed: number;
}
const chance = (i: number, j: number, seed: number) => (noise(i * 7.31 + .37, j * 5.17 + .61, 1, seed) + 1) / 2;
/** Distances of the streets from the middle: close in the old centre, wider towards the edge, none quite like the next. */
function lines(radius: number, first: number, seed: number) {
  const out = [0];
  for (const side of [-1, 1])
    for (let at = 0, k = 1; ; k++) {
      at += (first + 45 * Math.min(1, at / radius)) * (.85 + .4 * chance(k, side, seed));
      if (at > radius)
        break;
      out.push(side * at);
    }
  return out.sort((a, b) => a - b);
}
/**
 * The streets of a town that the map only names: a main street, side streets off it, back streets that join them. They
 * follow each other in bent rows as they were added over the years; at the edge many end early. Steep or wet ground
 * stays empty, and what cannot be reached from the middle is not built.
 */
export function streets(site: Site): Street[] {
  const { radius, place, seed } = site, us = lines(radius, 62, seed), vs = lines(radius, 58, seed + 1), zero = vs.indexOf(0), middle = us.indexOf(0);
  // The rows bend, more so away from the main street.
  const spot = (i: number, j: number): XY => {
    const u = us[i], v = vs[j], loose = Math.min(1, Math.abs(v) / 160);
    return place(u + loose * 26 * noise(u, v, 210, seed + 2), v + loose * 24 * noise(u, v, 230, seed + 3));
  };
  const nodes = us.map((u, i) => vs.map((v, j) => {
    const p = spot(i, j), turn = Math.atan2(v, u), edge = radius * (.8 + .22 * noise(Math.cos(turn) * 3 + 9, Math.sin(turn) * 3 + 9, 1.3, seed + 4));
    return { p, in: Math.hypot(u, v) < edge && site.free(p) };
  }));
  const kept = new Set<string>();
  const joins = (i: number, j: number, across: boolean) => {
    const a = nodes[i]?.[j], b = across ? nodes[i]?.[j + 1] : nodes[i + 1]?.[j];
    if (!a?.in || !b?.in)
      return false;
    const main = !across && j === zero, far = Math.hypot((us[i] + (across ? us[i] : us[i + 1])) / 2, (vs[j] + (across ? vs[j + 1] : vs[j])) / 2) / radius;
    const fall = Math.abs(site.height(a.p) - site.height(b.p)) / (Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) || 1);
    if (fall > .16 || !main && chance(i * 2 + Number(across), j, seed + 5) < .42 * far - .06)
      return false;
    return main && site.onRoad || site.open(a.p, b.p);
  };
  for (let i = 0; i < us.length; i++)
    for (let j = 0; j < vs.length; j++)
      for (const across of [false, true])
        if (joins(i, j, across))
          kept.add([i, j, Number(across)].join());
  // Reached from the middle, or not built.
  const start = nodes.flatMap((row, i) => row.map((n, j) => ({ i, j, far: n.in ? Math.abs(i - middle) + Math.abs(j - zero) : Infinity }))).reduce((a, b) => b.far < a.far ? b : a);
  const reached = new Set([start.i + ',' + start.j]), queue = [[start.i, start.j]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [a, b, k] of [[i + 1, j, [i, j, 0]], [i - 1, j, [i - 1, j, 0]], [i, j + 1, [i, j, 1]], [i, j - 1, [i, j - 1, 1]]] as [number, number, number[]][])
      if (kept.has(k.join()) && !reached.has(a + ',' + b)) {
        reached.add(a + ',' + b);
        queue.push([a, b]);
      }
  }
  const out: Street[] = [];
  const run = (count: number, at: (k: number) => [number, number], across: number, main: boolean) => {
    let path: XY[] = [];
    for (let k = 0; k < count; k++) {
      const [i, j] = at(k), goes = kept.has([i, j, across].join()) && reached.has(i + ',' + j);
      if (goes && !path.length)
        path.push(nodes[i][j].p);
      if (goes)
        path.push(across ? nodes[i][j + 1].p : nodes[i + 1][j].p);
      if ((!goes || k === count - 1) && path.length) {
        if (!(main && site.onRoad))
          out.push({ path, main });
        path = [];
      }
    }
  };
  for (let j = 0; j < vs.length; j++)
    run(us.length, i => [i, j], 0, j === zero);
  for (let i = 0; i < us.length; i++)
    run(vs.length, j => [i, j], 1, false);
  return out;
}
export interface Plot { path: XY[]; use: string; levels: number }
/** Houses along the streets: shops wall to wall in the middle, homes with gardens round it, farms where the town ends. */
export function homes(site: Site, all: Street[], centre: XY): Plot[] {
  const out: Plot[] = [];
  for (const [n, street] of all.entries()) {
    const width = street.width ?? (street.main ? 9 : 6);
    let turn = 0;
    for (let i = 1; i < street.path.length; i++) {
      const a = street.path[i - 1], b = street.path[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]), c = (b[0] - a[0]) / length, s = (b[1] - a[1]) / length;
      for (const side of [-1, 1])
        for (let at = 7; at < length - 7;) {
          const pick = (k: number) => chance(++turn, n * 13 + k, site.seed + 6), x = a[0] + c * at, y = a[1] + s * at, far = Math.hypot(x - centre[0], y - centre[1]) / site.radius;
          const old = far < .28 || street.main && far < .5, farm = far > .82, lot = old ? 9 + 5 * pick(1) : farm ? 34 + 22 * pick(1) : 16 + 8 * pick(1);
          if (at + lot > length - 5)
            break;
          const wide = old ? lot - .3 : 8 + 4 * pick(2), deep = old ? 10 + 5 * pick(3) : 7.5 + 3 * pick(3), back = old ? 1.5 : farm ? 9 + 8 * pick(4) : 4 + 4 * pick(4);
          const empty = pick(5) < (old ? .06 : .16);
          const u = at + lot / 2, v = side * (width / 2 + back + deep / 2);
          const box = (u0: number, v0: number, w: number, d: number): XY[] => [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([p, q]): XY => {
            const l = u0 + p * w / 2, t = v0 + q * d / 2;
            return [a[0] + c * l - s * t, a[1] + s * l + c * t];
          });
          const at0 = box(u, v, wide, deep), steep = Math.max(Math.abs(site.height(at0[0]) - site.height(at0[2])), Math.abs(site.height(at0[1]) - site.height(at0[3]))) / Math.hypot(wide, deep) > .24;
          if (!empty && !steep && site.free([a[0] + c * u - s * v, a[1] + s * u + c * v])) {
            out.push({ path: at0, use: old && street.main ? 'retail' : farm ? 'farm' : 'house', levels: old ? 2 + Number(pick(6) > .6) : 1 + Number(pick(6) > .55) });
            if (farm)
              out.push({ path: box(u + 6, v + side * (deep / 2 + 14), 18, 10), use: 'barn', levels: 1 });
          }
          at += lot;
        }
    }
  }
  return out;
}

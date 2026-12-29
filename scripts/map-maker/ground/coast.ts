import { inside, index, mix } from '../geometry.ts';
import type { Atlas, Feature, Grid, XY } from '../types.ts';
/** Heights up to this may still be sea where the shape of the land leaves them out: coarse heights smear the shore. */
const LOW_M = 6;
const holds = (f: Feature, p: XY) => inside(p, f.path) && !f.holes?.some(r => inside(p, r));
/** The part of a grid that hangs together with its lowest edge: a hollow below sea level inland is no sea. */
function flood(g: Grid, wet: (i: number) => boolean) {
  const bits = new Uint8Array(g.values.length), queue: number[] = [];
  const visit = (i: number) => {
    if (!bits[i] && wet(i)) {
      bits[i] = 1;
      queue.push(i);
    }
  };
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
}
const made = new WeakMap<Atlas, (p: XY) => boolean>();
/**
 * Where the sea is. A map may draw the sea, or the land. Land is often drawn only as far as the map was cut out, so what
 * lies outside it is sea only if it is low and hangs together with the edge of the heights; the hills beyond are land.
 */
export function ocean(m: Atlas) {
  let sea = made.get(m);
  if (sea)
    return sea;
  const coast = m.features.filter(f => f.layer === 'coast' && f.shape === 'Polygon'), land = coast.filter(f => f.p.kind === 'land'), drawn = coast.filter(f => f.p.kind === 'sea');
  const onLand = (p: XY) => land.some(f => holds(f, p));
  const at = (g: Grid, i: number): XY => [g.west + i % g.cols * g.cell, g.north - Math.floor(i / g.cols) * (g.dy ?? g.cell)];
  const masks = m.grids.map(g => drawn.length && !land.length ? null : flood(g, i => g.values[i] !== g.nodata && (land.length ? g.values[i] <= LOW_M && !onLand(at(g, i)) : g.values[i] <= 0)));
  sea = p => {
    if (drawn.some(f => holds(f, p)))
      return true;
    if (!coast.length || land.length)
      for (const [k, g] of m.grids.entries()) {
        const u = (p[0] - g.west) / g.cell, v = (g.north - p[1]) / (g.dy ?? g.cell);
        if (u < 0 || v < 0 || u > g.cols - 1 || v > g.rows - 1)
          continue;
        const mask = masks[k]!;
        if (!land.length)
          return !!mask[Math.round(v) * g.cols + Math.round(u)];
        // The land's own outline is finer than the grid: beside it one wet corner is enough.
        const i = Math.floor(u) + Math.floor(v) * g.cols, corners = [i, i + (u % 1 ? 1 : 0), i + (v % 1 ? g.cols : 0), i + (u % 1 ? 1 : 0) + (v % 1 ? g.cols : 0)];
        return corners.some(c => mask[c]) && !onLand(p);
      }
    return false;
  };
  made.set(m, sea);
  return sea;
}
export interface Shore { a: XY; b: XY }
/** The pieces of the drawn outlines that have water on one side: where the map was cut off, an outline is no shore. */
export function shoreline(m: Atlas): Shore[] {
  const sea = ocean(m);
  return m.features.filter(f => f.layer === 'coast').flatMap(f => [f.path, ...f.holes ?? []]).flatMap(ring => ring.slice(1).map((b, i) => ({ a: ring[i], b }))).filter(({ a, b }) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!l)
      return false;
    const [x, y] = mix(a, b, .5), u = (b[1] - a[1]) / l * 15, v = (a[0] - b[0]) / l * 15;
    return sea([x + u, y + v]) !== sea([x - u, y - v]);
  });
}
/** The sea as areas to draw, over this rectangle: its outline with the land cut out of it. */
export function seaAreas(m: Atlas, [west, south, east, north]: [number, number, number, number]): { path: XY[]; holes: XY[][] }[] {
  const coast = m.features.filter(f => f.layer === 'coast' && f.shape === 'Polygon'), land = coast.filter(f => f.p.kind === 'land'), sea = ocean(m);
  const out = coast.filter(f => f.p.kind === 'sea').map(f => ({ path: f.path, holes: f.holes ?? [] }));
  let wet = false;
  for (let i = 0; i <= 40 && !wet; i++)
    for (let j = 0; j <= 40 && !wet; j++)
      wet = sea([west + (east - west) * i / 40, south + (north - south) * j / 40]);
  if (land.length && wet)
    out.push({ path: [[west, south], [east, south], [east, north], [west, north], [west, south]], holes: land.map(f => f.path) }, ...land.flatMap(f => f.holes ?? []).map(path => ({ path, holes: [] })));
  return out;
}
export const nearShore = (shore: Shore[]) => index(shore, v => [v.a, v.b], 300);

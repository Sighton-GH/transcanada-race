import { dist, hit, index, inside, nearest } from '../geometry.ts';
import type { Design, Feature, Ground, Note, XY } from '../types.ts';
/** A house as the game draws it: the smallest rectangle round its outline. */
export interface Box { x: number; y: number; long: number; wide: number; angle: number }
export function box(path: XY[]): Box {
  let best: Box & { size: number } | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], l = dist(a, b);
    if (l < 1.2)
      continue;
    const u = (b[0] - a[0]) / l, v = (b[1] - a[1]) / l;
    let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const [x, y] of path) {
      l0 = Math.min(l0, x * u + y * v);
      l1 = Math.max(l1, x * u + y * v);
      w0 = Math.min(w0, y * u - x * v);
      w1 = Math.max(w1, y * u - x * v);
    }
    const size = (l1 - l0) * (w1 - w0), m = (l0 + l1) / 2, w = (w0 + w1) / 2;
    if (!best || size < best.size)
      best = { size, x: m * u - w * v, y: m * v + w * u, long: (l1 - l0) / 2, wide: (w1 - w0) / 2, angle: Math.atan2(v, u) };
  }
  return best ?? { x: path[0][0], y: path[0][1], long: 3, wide: 3, angle: 0 };
}
export const corners = ({ x, y, long, wide, angle }: Box): XY[] => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]): XY => [x + a * long * c - b * wide * s, y + a * long * s + b * wide * c]);
};
/** How far two boxes reach into each other, and the shortest way for the first to get out; nothing if they only touch. */
export function inEachOther(a: Box, b: Box): { depth: number; way: XY } | undefined {
  let depth = Infinity, way: XY = [0, 0];
  const dx = a.x - b.x, dy = a.y - b.y;
  if (dx * dx + dy * dy > (a.long + a.wide + b.long + b.wide) ** 2)
    return;
  for (const t of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const u = Math.cos(t), v = Math.sin(t), reach = (q: Box) => q.long * Math.abs(Math.cos(q.angle - t)) + q.wide * Math.abs(Math.sin(q.angle - t));
    const apart = dx * u + dy * v, over = reach(a) + reach(b) - Math.abs(apart);
    if (over <= 0)
      return;
    if (over < depth) {
      depth = over;
      way = apart < 0 ? [-u, -v] : [u, v];
    }
  }
  return { depth, way };
}
/** Walls of a terrace stand against each other, and maps draw them a little into one another. */
const TOUCH_M = .6;
/**
 * Puts the houses of a map where they can stand: off the pavement of roads and streets, off railways and water, and not
 * in each other. A house that stands badly is pushed out the shortest way, then turned along the street, then made
 * smaller, and only then left out. Houses that merely touch stay as they are.
 */
export function plots(houses: Feature[], features: Feature[], g: Ground, d: Design) {
  interface Strip { a: XY; b: XY; half: number }
  const strips: Strip[] = [];
  for (let i = 1; i < d.stations.length; i++) {
    const p = d.stations[i - 1], q = d.stations[i];
    strips.push({ a: [p.e, p.n], b: [q.e, q.n], half: q.widthM / 2 + 5 });
  }
  for (const f of features)
    if (f.shape === 'LineString' && f.id !== d.roadId && ['streets', 'roads', 'railways', 'water'].includes(f.layer) && f.p.tunnel !== true) {
      const half = (f.p.widthM ?? (f.layer === 'railways' ? 6 : f.layer === 'water' ? 8 : f.p.kind === 'service' ? 4 : f.p.kind === 'track' ? 3.4 : 7)) / 2 + (f.layer === 'streets' ? .5 : 2);
      for (let i = 1; i < f.path.length; i++)
        strips.push({ a: f.path[i - 1], b: f.path[i], half });
    }
  const ways = index(strips, t => [t.a, t.b], 60), squares = index(features.filter(f => f.shape === 'Polygon' && (f.p.place === 'square' || f.layer === 'water')), f => f.path);
  const placed = new Map<string, Box[]>(), notes: Note[] = [], out: Feature[] = [];
  const cells = (b: Box) => {
    const r = Math.hypot(b.long, b.wide), list: string[] = [];
    for (let i = Math.floor((b.x - r) / 40); i <= (b.x + r) / 40; i++)
      for (let j = Math.floor((b.y - r) / 40); j <= (b.y + r) / 40; j++)
        list.push(i + ',' + j);
    return list;
  };
  /** The worst thing in the way of a house here, and the way out of it. */
  const clash = (b: Box) => {
    let worst: { depth: number; way: XY } | undefined;
    const add = (v?: { depth: number; way: XY }, loose = 0) => {
      if (v && v.depth > loose && (!worst || v.depth > worst.depth))
        worst = v;
    };
    const outline = corners(b);
    for (const { a, b: c, half } of ways(outline, 12)) {
      const l = dist(a, c);
      if (l)
        add(inEachOther(b, { x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2, long: l / 2, wide: half, angle: Math.atan2(c[1] - a[1], c[0] - a[0]) }), .05);
    }
    for (const k of cells(b))
      for (const other of placed.get(k) ?? [])
        add(inEachOther(b, other), Math.min(TOUCH_M, .2 * Math.min(b.wide, other.wide)));
    for (const f of squares(outline))
      if (outline.some(p => inside(p, f.path)) || f.path.some((p, i) => i && outline.some((q, j) => j && hit(f.path[i - 1], p, outline[j - 1], q)))) {
        const p = f.path.reduce((best, q, i) => { const v = i ? nearest([b.x, b.y], f.path[i - 1], q) : q; return dist(v, [b.x, b.y]) < dist(best, [b.x, b.y]) ? v : best; }), l = dist(p, [b.x, b.y]) || 1, sign = inside([b.x, b.y], f.path) ? 1 : -1;
        add({ depth: 4, way: [(p[0] - b.x) / l * sign, (p[1] - b.y) / l * sign] });
      }
    if (g.water?.(b.x, b.y) !== undefined)
      add({ depth: 99, way: [0, 0] });
    return worst;
  };
  const settle = (start: Box, far: number) => {
    const b = { ...start };
    for (let k = 0; k < 14; k++) {
      const c = clash(b);
      if (!c)
        return b;
      if (Math.hypot(b.x - start.x, b.y - start.y) > far || c.depth > far * 2)
        return;
      b.x += c.way[0] * (c.depth + .05);
      b.y += c.way[1] * (c.depth + .05);
    }
  };
  for (const house of houses) {
    const given = box(house.path);
    let how = '', b = settle(given, 14);
    if (b && Math.hypot(b.x - given.x, b.y - given.y) > .5)
      how = 'Moved';
    if (!b) {
      // Along the nearest street.
      let street: Strip | undefined, near = 40;
      for (const t of ways([[given.x, given.y]], 40)) {
        const l = dist([given.x, given.y], nearest([given.x, given.y], t.a, t.b));
        if (l < near) {
          near = l;
          street = t;
        }
      }
      if (street) {
        const angle = Math.atan2(street.b[1] - street.a[1], street.b[0] - street.a[0]);
        b = settle({ ...given, angle }, 16);
        how = 'Turned';
      }
    }
    for (const k of [.8, .6, .45])
      if (!b && given.long * k > 2.5 && given.wide * k > 2.5) {
        b = settle({ ...given, long: given.long * k, wide: given.wide * k }, 16);
        how = 'Made smaller';
      }
    if (!b) {
      notes.push({ level: 'left-out', where: house.id, what: 'No room for a house', why: 'Streets, water or other houses fill its place' });
      continue;
    }
    if (how)
      notes.push({ level: 'made', where: house.id, what: 'House: ' + how.toLowerCase(), why: 'It stood on a street or in another house' });
    for (const k of cells(b)) {
      const list = placed.get(k);
      if (list)
        list.push(b);
      else
        placed.set(k, [b]);
    }
    out.push(how ? { ...house, path: corners(b) } : house);
  }
  return { houses: out, notes };
}

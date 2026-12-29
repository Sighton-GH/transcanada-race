import { dist } from './geometry.ts';
import type { XY, Props } from './types.ts';
export type Link = {
  to: string;
  tags: Props;
  way: string;
};
export function routePath(nodes: Map<string, XY>, graph: Map<string, Link[]>, from: XY, to: XY, mode: string) {
  const snap = (p: XY) => [...graph.keys()].reduce((a, b) => dist(nodes.get(a)!, p) < dist(nodes.get(b)!, p) ? a : b);
  if (!graph.size)
    throw Error('No road with that reference');
  const start = snap(from), end = snap(to), cost = new Map([[start, 0]]);
  const prev = new Map<string, {
    id: string;
    link: Link;
  }>(), open = new Set([start]);
  const estimate = (id: string) => cost.get(id)! + (mode === 'now' ? 0 : dist(nodes.get(id)!, nodes.get(end)!));
  while (open.size) {
    const a = [...open].reduce((x, y) => estimate(x) < estimate(y) ? x : y);
    open.delete(a);
    if (a === end)
      break;
    for (const link of graph.get(a)!) {
      const b = link.to, t = link.tags;
      if (mode !== 'now' && ['no', 'private'].includes(t.motor_vehicle ?? t.access))
        continue;
      const metres = dist(nodes.get(a)!, nodes.get(b)!);
      const speed = Math.min(130, parseFloat(t.maxspeed) || ({ motorway: 100, trunk: 90, primary: 80 } as Record<string, number>)[t.highway] || 50);
      const c = cost.get(a)! + metres * (mode === 'b' ? 130 / Math.max(1, speed) : 1);
      if (c < (cost.get(b) ?? Infinity)) {
        prev.set(b, { id: a, link });
        cost.set(b, c);
        open.add(b);
      }
    }
  }
  if (!prev.has(end))
    throw Error('Choose distinct ends joined in this direction');
  const ids = [end], links: Link[] = [];
  for (let a = end; a !== start;) {
    const v = prev.get(a)!;
    ids.push(v.id);
    links.push(v.link);
    a = v.id;
  }
  return { ids: ids.reverse(), links: links.reverse() };
}

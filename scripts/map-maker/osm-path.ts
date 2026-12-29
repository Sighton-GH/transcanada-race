import { dist } from './geometry.ts';
import type { XY, Props } from './types.ts';
import type { Restriction } from './osm-relations.ts';
export type Link = {
  to: string;
  tags: Props;
  way: string;
};
export function metricSpeed(value: unknown) {
  const s = String(value), v = parseFloat(s);
  return v > 0 ? Math.round(v * (/mph/i.test(s) ? 1.609344 : 1)) : undefined;
}
export function routePath(nodes: Map<string, XY>, graph: Map<string, Link[]>, from: XY, to: XY, mode: string, turns: Restriction[] = []) {
  if (!graph.size)
    throw Error('No road with that reference');
  const snap = (p: XY) => [...graph.keys()].reduce((a, b) => dist(nodes.get(a)!, p) < dist(nodes.get(b)!, p) ? a : b);
  const start = snap(from), end = snap(to), states = new Map<string, {
    at: string;
    cost: number;
    previous?: string;
    link?: Link;
  }>();
  const open = new Set(['start']);
  states.set('start', { at: start, cost: 0 });
  const estimate = (key: string) => { const a = states.get(key)!; return a.cost + (mode === 'now' ? 0 : dist(nodes.get(a.at)!, nodes.get(end)!)); };
  const restrictions = new Map<string, Restriction[]>();
  for (const t of turns) {
    const key = t.via + '/' + t.from;
    if (!restrictions.has(key))
      restrictions.set(key, []);
    restrictions.get(key)!.push(t);
  }
  while (open.size) {
    const key = [...open].reduce((a, b) => estimate(a) < estimate(b) ? a : b), state = states.get(key)!, a = state.at;
    open.delete(key);
    if (a === end && state.previous) {
      const links: Link[] = [], ids = [end];
      let cursor = state;
      while (cursor.previous) {
        links.push(cursor.link!);
        cursor = states.get(cursor.previous)!;
        ids.push(cursor.at);
      }
      return { ids: ids.reverse(), links: links.reverse() };
    }
    for (const link of graph.get(a)!) {
      const b = link.to, t = link.tags;
      if (mode !== 'now') {
        if (['no', 'private'].includes(t.motor_vehicle ?? t.access))
          continue;
        if (restrictions.get(a + '/' + state.link?.way)?.some(r => r.only !== (link.way === r.to)))
          continue;
      }
      const speed = Math.min(130, metricSpeed(t.maxspeed) ?? ({ motorway: 100, trunk: 90, primary: 80 } as Record<string, number>)[t.highway] ?? 50);
      const cost = state.cost + dist(nodes.get(a)!, nodes.get(b)!) * (mode === 'b' ? 130 / speed : 1);
      const next = b + '/' + link.way;
      if (cost < (states.get(next)?.cost ?? Infinity)) {
        states.set(next, { at: b, cost, previous: key, link });
        open.add(next);
      }
    }
  }
  throw Error('Choose distinct ends joined in this direction');
}

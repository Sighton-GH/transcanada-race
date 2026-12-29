import { dist } from './geometry.ts';
import type { XY, Props } from './types.ts';
import type { Restriction } from './osm-relations.ts';
export type Link = {
  to: string;
  tags: Props;
  way: string;
  /** Carries the number of the road that is looked for. */
  own: boolean;
};
export function metricSpeed(value: unknown) {
  const s = String(value), v = parseFloat(s);
  return v > 0 ? Math.round(v * (/mph/i.test(s) ? 1.609344 : 1)) : undefined;
}
/**
 * The way a driver would take along a numbered road, by time. A stretch where the mapper left the number off, as at a
 * roundabout or a bridge, is passed over other roads; that counts six times, so the numbered road is never left for a short cut.
 */
export function routePath(nodes: Map<string, XY>, graph: Map<string, Link[]>, from: XY, to: XY, turns: Restriction[] = []) {
  const own = [...new Set([...graph].flatMap(([id, links]) => links.filter(l => l.own).flatMap(l => [id, l.to])))];
  if (!own.length)
    throw Error('No road with that reference');
  const snap = (p: XY) => own.reduce((a, b) => dist(nodes.get(a)!, p) <= dist(nodes.get(b)!, p) ? a : b);
  const start = snap(from), end = snap(to), goal = nodes.get(end)!, states = new Map<string, {
    at: string;
    cost: number;
    previous?: string;
    link?: Link;
    done?: boolean;
  }>();
  // The open states, cheapest first: a heap, because a long road has many thousands of them.
  const heap: { key: string; total: number }[] = [], push = (key: string, total: number) => {
    let i = heap.push({ key, total }) - 1;
    while (i && heap[i].total < heap[i - 1 >> 1].total) {
      [heap[i], heap[i - 1 >> 1]] = [heap[i - 1 >> 1], heap[i]];
      i = i - 1 >> 1;
    }
  }, pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const next = [2 * i + 1, 2 * i + 2].filter(k => k < heap.length).reduce((a, b) => heap[b].total < heap[a].total ? b : a, i);
        if (next === i)
          break;
        [heap[i], heap[next]] = [heap[next], heap[i]];
        i = next;
      }
    }
    return top.key;
  };
  states.set('start', { at: start, cost: 0 });
  push('start', 0);
  const restrictions = new Map<string, Restriction[]>();
  for (const t of turns) {
    const key = t.via + '/' + t.from;
    restrictions.set(key, [...restrictions.get(key) ?? [], t]);
  }
  while (heap.length) {
    const key = pop(), state = states.get(key)!, a = state.at;
    if (state.done)
      continue;
    state.done = true;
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
      if (['no', 'private'].includes(t.motor_vehicle ?? t.access))
        continue;
      if (restrictions.get(a + '/' + state.link?.way)?.some(r => r.only !== (link.way === r.to)))
        continue;
      const speed = Math.min(130, metricSpeed(t.maxspeed) ?? ({ motorway: 100, trunk: 90, primary: 80 } as Record<string, number>)[t.highway] ?? 50);
      const cost = state.cost + dist(nodes.get(a)!, nodes.get(b)!) * 130 / speed * (link.own ? 1 : 6);
      const next = b + '/' + link.way;
      if (cost < (states.get(next)?.cost ?? Infinity)) {
        states.set(next, { at: b, cost, previous: key, link });
        push(next, cost + dist(nodes.get(b)!, goal));
      }
    }
  }
  throw Error('Choose distinct ends joined in this direction');
}

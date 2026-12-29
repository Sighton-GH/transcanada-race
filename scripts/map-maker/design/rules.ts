import defaults from '../standards.json' with { type: 'json' };
import type { Atlas } from '../types.ts';
export function rules(m: Atlas) {
  const r = { ...defaults, ...m.meta.standards };
  for (const k of ['grade', 'shift', 'clearance', 'earth'] as const)
    r[k] = { ...defaults[k], ...m.meta.standards?.[k] };
  return r as typeof defaults & {
    grade: Record<string, number>;
    shift: Record<string, number>;
    clearance: Record<string, number>;
  };
}
export const friction = (v: number) => Math.max(.08, .245 - .0013 * v);
export const radius = (v: number, bank = .06) => v * v / (127 * (bank + friction(v)));
export const sight = (v: number, r = defaults) => .278 * r.reaction * v + .039 * v * v / r.braking;
export const transition = (v: number, r: number, jerk = .6) => .0214 * v ** 3 / (r * jerk);
export function solve<T>(rows: T[][], cost: (v: T, i: number) => number, edge: (a: T, b: T, i: number) => number) {
  let prev = rows[0].map(v => cost(v, 0));
  const links: number[][] = [[]];
  for (let i = 1; i < rows.length; i++) {
    links.push([]);
    prev = rows[i].map(v => {
      let best = Infinity, choice = 0;
      for (let j = 0; j < prev.length; j++) {
        const n = prev[j] + edge(rows[i - 1][j], v, i);
        if (n < best) {
          best = n;
          choice = j;
        }
      }
      links[i].push(choice);
      return best + cost(v, i);
    });
  }
  let j = prev.indexOf(Math.min(...prev));
  const path: T[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    path[i] = rows[i][j];
    j = links[i][j];
  }
  return path;
}

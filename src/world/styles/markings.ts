import type { WorldRoute } from '../route';
import { look } from './active';

export interface Markings { /** Chainages of the turn arrows. */ readonly arrows: readonly number[]; /** From this chainage on passing is allowed (1) or not (0). */ readonly zones: readonly (readonly [number, number])[] }
/** The paint that a made road brings with it, along the whole race route. Its files say it for each leg from the leg's own start. */
export function routeMarkings(route: WorldRoute, all = look?.markings): Markings | undefined {
  if (!all) return undefined;
  const legs = route.sections.length ? route.sections.map(q => ({ id: q.route.id, offsetM: q.offsetM, startM: q.startM })) : [{ id: route.id, offsetM: 0, startM: 0 }];
  const parts = legs.flatMap(leg => all[leg.id] ? [{ ...leg, ...all[leg.id]! }] : []);
  if (!parts.length) return undefined;
  return { arrows: parts.flatMap(p => (p.arrows ?? []).map(s => s + p.offsetM)), zones: parts.flatMap(p => (p.zones ?? []).map(([s, on], i): [number, number] => [i ? s! + p.offsetM : p.startM, on!])) };
}

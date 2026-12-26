/**
 * Bridges of the sections beyond Banff: where their piers stand and how the deck is made. Piers are
 * laid out from each bridge's true ends, so every tile a long bridge crosses places the same ones
 * (the older sections space theirs from the start of each tile, and stay as they are).
 *
 * The Confederation Bridge is drawn after public descriptions of it: 12.9 km long; fourteen 93 m approach spans
 * from New Brunswick, 45 spans over the main crossing (43 of 250 m between two of 165 m) and the
 * approach spans on the Prince Edward Island side; a concrete box girder 14 m deep over the main piers and 4.5 m deep
 * at midspan; an 11 m wide roadway between 1.1 m concrete walls; and cones round the pier shafts at the waterline
 * that break the ice.
 */
import type { WorldRoute } from './route';

type BridgeRoute = Pick<WorldRoute, 'id' | 'points'> & { data: { corridor?: { ownProfiles?: readonly { readonly name: string; readonly fromM: number; readonly toM: number }[] } } };
export interface BridgeSpan { fromM: number; toM: number; /** Chainages of the piers, in order. */ piers: readonly number[]; look?: BridgeLook }
/** What a bridge draws differently from the plain deck of corridor-grading.ts. */
export interface BridgeLook { name: string; parapetM: number; /** Depth of the deck slab beside its box girder. */ slabM: number; fromM: number; toM: number; mainFromM: number; mainToM: number }

const APPROACH_SPAN_M = 93, MAIN_SPAN_M = 250, END_SPAN_M = 165, MAIN_SPANS = 43, WEST_APPROACH_SPANS = 14;
/** Length of span a plain bridge of this length is built with (typical highway overpasses, river and long water crossings). */
export function plainSpanM(lengthM: number): number { return lengthM < 300 ? 38 : lengthM < 1500 ? 52 : 64; }

const cache = new WeakMap<object, readonly BridgeSpan[]>();
/** Every bridge of a section beyond Banff, from its first to its last station; none on the older sections. */
export function bridgeSpans(route: BridgeRoute): readonly BridgeSpan[] {
  let spans = cache.get(route);
  if (!spans) {
    const found: Array<[number, number]> = [];
    let open: [number, number] | undefined;
    if (route.data?.corridor) for (const p of route.points) {
      if (p.structure === 'bridge') { if (open) open[1] = p.chainage; else found.push(open = [p.chainage, p.chainage]); } else open = undefined;
    }
    cache.set(route, spans = found.map(([fromM, toM]) => layout(route, fromM, toM)));
  }
  return spans;
}

function layout(route: BridgeRoute, fromM: number, toM: number): BridgeSpan {
  const length = toM - fromM, own = route.data.corridor?.ownProfiles?.find(p => p.name === 'Confederation Bridge' && p.fromM < toM && p.toM > fromM);
  if (own) {
    const piers: number[] = [], mainFromM = fromM + WEST_APPROACH_SPANS * APPROACH_SPAN_M, mainToM = mainFromM + 2 * END_SPAN_M + MAIN_SPANS * MAIN_SPAN_M;
    for (let k = 1; k <= WEST_APPROACH_SPANS; k++) piers.push(fromM + k * APPROACH_SPAN_M);
    for (let k = 0; k <= MAIN_SPANS; k++) piers.push(mainFromM + END_SPAN_M + k * MAIN_SPAN_M);
    const left = toM - mainToM, count = Math.max(1, Math.round(left / APPROACH_SPAN_M));
    if (left > 0) for (let k = 0; k < count; k++) piers.push(mainToM + left * k / count);
    return { fromM, toM, piers: piers.filter(s => s > fromM + 10 && s < toM - 10), look: { name: own.name, parapetM: 1.1, slabM: .9, fromM, toM, mainFromM, mainToM } };
  }
  const count = Math.max(1, Math.round(length / plainSpanM(length)));
  return { fromM, toM, piers: length < 30 ? [] : Array.from({ length: count - 1 }, (_, k) => fromM + length * (k + 1) / count) };
}

/** Piers between two chainages; null on the older sections, which space theirs by tile. */
export function pierStations(route: BridgeRoute, fromM: number, toM: number): number[] | null {
  if (!route.data?.corridor) return null;
  // A box girder stands on piers of its own (box-girder.ts).
  return bridgeSpans(route).filter(b => !b.look && b.toM >= fromM && b.fromM <= toM).flatMap(b => b.piers.filter(s => s >= fromM && s < toM));
}
/** Look of the bridge at a chainage, or undefined for a plain one; null when the route has only plain bridges. */
export function bridgeLook(route: BridgeRoute): ((chainage: number) => BridgeLook | undefined) | null {
  const special = bridgeSpans(route).filter(b => b.look);
  return special.length ? chainage => special.find(b => chainage >= b.fromM - .5 && chainage <= b.toM + .5)?.look : null;
}
/** Depth of the box girder below the pavement at a chainage: deepest over the piers, on a parabola between them. */
export function girderDepthM(bridge: BridgeSpan, chainage: number): number {
  const stops = [bridge.fromM, ...bridge.piers, bridge.toM];
  let k = 1;
  while (k < stops.length - 1 && stops[k]! < chainage) k++;
  const a = stops[k - 1]!, b = stops[k]!, long = (b - a) > 200, end = (s: number) => {
    // The last main piers carry a long span on one side and a short one on the other.
    const main = s > bridge.fromM + 1 && s < bridge.toM - 1 && s > bridge.look!.mainFromM + 1 && s < bridge.look!.mainToM - 1;
    return main ? 14 : 5;
  };
  const u = Math.max(0, Math.min(1, (chainage - a) / (b - a))), middle = long ? 4.5 : (b - a) > 120 ? 4 : 3, side = u < .5 ? end(a) : end(b), v = Math.abs(2 * u - 1);
  return middle + (side - middle) * v * v;
}

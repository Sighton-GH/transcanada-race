/** A made-up interchange in the open Fraser Valley (km 65.4): a skewed overpass, two diagonal ramps, a loop and a flyover, mapped 12 m wide of where the game draws the eastbound lanes. */
import type { RoadLinkData, RoadLinkSpec } from '../../src/world/road-links';
import { highwaySide } from '../../src/world/road-links';
import type { WorldRoute } from '../../src/world/route';

/** How far to the right of the drawn carriageway the mapped one lies. */
export const MAPPED_SHIFT_M = 12;

export function madeUpLinks(route: WorldRoute): RoadLinkData {
  const edge = (s: number, side: 1 | -1) => highwaySide(route, s, side).line, X = 65430;
  const right = (s: number, d: number): [number, number] => [s, edge(s, 1) + MAPPED_SHIFT_M + d], left = (s: number, d: number): [number, number] => [s, edge(s, -1) - d];
  const globe = ([s, d]: [number, number]): [number, number, number] => {
    const p = route.sample(s), g = route.frame.toGlobal({ x: p.x + Math.cos(p.heading) * d, y: p.y - .4, z: p.z - Math.sin(p.heading) * d });
    return [g.lat, g.lon, g.height];
  };
  const onRoad = (d: number): [number, number] => [X + d * .3, d], r = edge(X, 1) + MAPPED_SHIFT_M + 50, l = edge(X, -1) - 94;
  const loop = Array.from({ length: 13 }, (_, i) => { const a = i * Math.PI / 12; return left(65320 - 45 * Math.sin(a), 49 - 45 * Math.cos(a)); });
  // Half a circle of 62 m round the middle of the road, over both carriageways.
  const middle = (edge(66600, 1) + edge(66600, -1)) / 2, turn = Array.from({ length: 13 }, (_, i): [number, number] => { const a = i * Math.PI / 12; return [66600 + 62 * Math.sin(a), middle + 62 * Math.cos(a)]; });
  const link = (id: string, points: Array<[number, number]>, rest: Partial<RoadLinkSpec>): RoadLinkSpec => ({ id, kind: 'ramp', lanes: 1, oneway: true, level: 0, points: points.map(globe), ...rest });
  return { routeId: route.id, licence: 'made up for tests', source: 'made up for tests', groups: [{
    id: 'test', exit: '66', name: 'Test', fromM: 64800, toM: 66900, edges: [64700, 65200, 65700, 66200, 66900].map(s => [s, edge(s, -1), edge(s, 1) + MAPPED_SHIFT_M]),
    links: [
      { ...link('road', [onRoad(-260), onRoad(-100), onRoad(0), onRoad(100), onRoad(260)], { kind: 'road', lanes: 2, oneway: false, level: 1, bridges: [[215, 315]] }) },
      link('east-off', [right(64850, -5), right(64950, 3), right(65100, 14), right(65300, 34), onRoad(r)], { leaves: 'with', endsOn: 'road', name: 'Exit 66' }),
      link('east-on', [onRoad(r), right(65580, 34), right(65750, 12), right(65900, 2), right(66000, -5)], { joins: 'with', startsOn: 'road' }),
      link('west-loop', [left(65420, -5), left(65370, 2), ...loop, onRoad(l)], { leaves: 'against', endsOn: 'road' }),
      link('flyover', [right(66250, -5), right(66350, 4), right(66450, 18), ...turn, left(66450, 18), left(66350, 4), left(66280, -5)], { leaves: 'with', joins: 'against', level: 2, bridges: [[380, 560]] }),
    ],
  }] };
}

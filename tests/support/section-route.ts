/** A straight, level road of a section beyond Banff for tests: two-way, divided between `spans`, two-way again. */
import { LocalFrame, geodesicDistance } from '../../src/world/geodesy';
import type { SectionCorridorData } from '../../src/world/section-registry';
import { WorldRoute, type RouteCoordinate } from '../../src/world/route';

export interface SectionRouteOptions { id?: string; lengthM?: number; widthM?: number; spans?: Array<[number, number]>; gaps?: Array<[number, number]>; structure?: (chainage: number) => 'road' | 'bridge' | 'tunnel'; dividedTraffic?: boolean }
export function sectionRoute(options: SectionRouteOptions = {}): WorldRoute {
  const { id = 'test-section', lengthM = 6000, widthM = 9, spans = [[2200, 4400]], gaps = [[2200, 12], [4400, 12]] } = options;
  const origin = { lat: 49.8, lon: -96.9, height: 0 }, frame = new LocalFrame(origin), points: Array<RouteCoordinate & { structure?: 'road' | 'bridge' | 'tunnel' }> = [];
  let chainage = 0;
  for (let z = 0; z <= lengthM; z += 20) {
    const geo = frame.toGlobal({ x: 0, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: widthM, sourceId: 'test-section', ...(options.structure ? { structure: options.structure(chainage) } : {}) });
  }
  const corridor: SectionCorridorData = { schema: 'tcr-section-corridor/1', source: 'test', medianGaps: gaps, roadsideSections: [], dividedTraffic: options.dividedTraffic ?? true, groundReachM: 820 };
  return new WorldRoute({ schemaVersion: 1, id, title: 'Test section', fullRouteComplete: false, elevationStatus: 'synthetic flat', sourceIds: ['test-section'], origin, points, undivided: true, dividedSpans: spans, corridor } as ConstructorParameters<typeof WorldRoute>[0]);
}

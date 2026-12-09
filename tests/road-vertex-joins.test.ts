import { describe, expect, it } from 'vitest';
import { LocalFrame } from '../src/world/geodesy';
import type { Geodetic } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';
import type { RouteCoordinate } from '../src/world/route';
import { buildRoadGeometry } from '../src/world/road-surface';
import { SurfaceSampler } from '../src/world/surface-sampler';

const origin: Geodetic = {lat: 49, lon: -123, height: 20};
const frame = new LocalFrame(origin);

function makeRoute(coords: readonly (readonly [number, number])[], firstJoin = 0): WorldRoute {
  let chainage = 0;
  const points: RouteCoordinate[] = coords.map(([x, z], i) => {
    const p = coords[i - 1];
    if (p) chainage += Math.hypot(x - p[0], z - p[1]);
    return {...frame.toGlobal({x, y: 0, z}), chainage, width: 8, sourceId: 'synthetic-corner'};
  });
  return new WorldRoute({
    schemaVersion: 1, id: 'synthetic-corner', title: 'Synthetic corner', fullRouteComplete: false,
    elevationStatus: 'test', origin, points, sourceIds: ['synthetic-corner'], meshVertexJoinsFromM: firstJoin,
  });
}

describe('source-vertex road mesh joins', () => {
  it('preserves asphalt across a source corner at the exact station and both edges', () => {
    const route = makeRoute([[0, 0], [0, 11.25], [16, 11.25]]);
    const geometry = buildRoadGeometry(route);
    expect(geometry.samples.map(sample => sample.chainage)).toContain(11.25);
    const sampler = new SurfaceSampler([geometry]);
    for (const station of [10.9, 11.25, 11.6]) {
      const p = route.sample(station);
      for (const offset of [-3.7, 3.7]) {
        const x = p.x + Math.cos(p.heading) * offset, z = p.z - Math.sin(p.heading) * offset;
        expect(sampler.sample(x, z), `missing asphalt at ${station} m / ${offset} m`).toBeDefined();
      }
    }
  });

  it('fails closed for folded joins and starts that are not source stations', () => {
    expect(() => buildRoadGeometry(makeRoute([[0, 0], [0, 3], [10, 3]]))).toThrow(/Folded road strip.*synthetic-corner/);
    expect(() => makeRoute([[0, 0], [0, 11.25], [16, 11.25]], 8)).toThrow(/source station/);
  });
});

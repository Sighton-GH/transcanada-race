/** NFR-02, RTE-02: a route's packed stations give back exactly what the package holds, and answer like the plain ones. */
import { describe, expect, it } from 'vitest';
import { WorldRoute, type RouteCoordinate, type RoutePackage } from '../src/world/route';
import { StationStore } from '../src/world/station-store';
import { raceWorld } from './support/ground-tiles';

const points: RouteCoordinate[] = Array.from({ length: 400 }, (_, i) => ({ lat: 49.2 + i * 9e-5, lon: -122.8, height: 10 + Math.sin(i / 20), chainage: 0, width: 9 + (i % 5) / 7, sourceId: `line-${Math.floor(i / 40)}`, ...(i % 3 ? { structure: i % 50 < 8 ? 'bridge' as const : 'road' as const } : {}) }));
points.forEach((p, i) => { if (i) p.chainage = points[i - 1]!.chainage + 10.0077; });

describe('packed stations', () => {
  it('give back every station of a package to the last digit, names and structures included', () => {
    const store = new StationStore(points);
    expect(points.map((_, i) => store.coordinate(i))).toEqual(points);
  });

  it('make their lists only when asked, and a widened road shows in them', () => {
    const data = { schemaVersion: 1, id: 'test', title: 'test', fullRouteComplete: false, elevationStatus: '', sourceIds: [], origin: { lat: 49.2, lon: -122.8, height: 0 }, points } as unknown as RoutePackage, route = new WorldRoute(data);
    expect(route.data.points).toEqual(points); expect(route.points.map(({ x: _x, y: _y, z: _z, ...p }) => p)).toEqual(points);
    route.widen(100, (chainage, width) => chainage > 200 ? undefined : width + 1);
    const { width } = route.sample(150); expect(width).toBeGreaterThan(9.9); expect(route.data.points[15]!.width).toBeCloseTo(points[15]!.width + 1, 9); expect(route.points[15]!.width).toBe(route.data.points[15]!.width);
    expect(route.data.points[30]!.width).toBe(points[30]!.width); expect(points[15]!.width).toBeLessThan(10);
  });

  it('answer like the plain list all along the race', async () => {
    const { route } = await raceWorld(), list = route.points; let i = 1;
    for (let m = 3; m < route.length; m += 977.3) {
      while (list[i]!.chainage <= m) i++;
      const a = list[i - 1]!, b = list[i]!, t = (m - a.chainage) / (b.chainage - a.chainage), at = route.sample(m), out = { x: 0, y: 0, z: 0, width: 0 }; route.placeAt(m, out);
      expect(at.x).toBe(a.x + (b.x - a.x) * t); expect(at.height).toBe(a.height + (b.height - a.height) * t); expect(at.sourceId).toBe(a.sourceId);
      expect(out).toEqual({ x: at.x, y: at.y, z: at.z, width: at.width });
    }
  }, 60_000);
});

import { describe, expect, it } from 'vitest';
import { buildRoadStrip } from '../src/world/road-surface';
import type { RouteSample } from '../src/world/route';

function station(chainage: number, y: number): RouteSample {
  return { x: 0, y, z: chainage - 7900, lon: -123, lat: 49, height: y,
    chainage, sourceId: 'synthetic-test-only', width: 8, heading: 0, grade: .04 };
}

describe('road strip from explicit source windows', () => {
  it('keeps the identical shared edge, height, winding and texture station', () => {
    const points = [station(7900, 140), station(7903.25, 140.13), station(7908, 140.32)];
    const a = buildRoadStrip(points.slice(0, 2), 0);
    const b = buildRoadStrip(points.slice(1), 0);
    expect(a.positions.slice(-6)).toEqual([-4, 140.13, 3.25, 4, 140.13, 3.25]);
    expect(b.positions.slice(0, 6)).toEqual(a.positions.slice(-6));
    expect(b.uvs.slice(0, 4)).toEqual(a.uvs.slice(-4));
    expect(a.indices).toEqual([0, 2, 1, 1, 2, 3]);
    expect(b.indices).toEqual(a.indices);
  });
  it('rejects a repeated source station instead of emitting degenerate triangles', () => {
    expect(() => buildRoadStrip([station(7900, 140), station(7900, 141)], 0)).toThrow(/stations must increase/);
  });
  it('preserves crossfall about the centreline without touching the legacy default', () => {
    const points = [station(7900, 140), station(7904, 141)];
    expect(buildRoadStrip(points, 0, [-.025, 0]).positions.slice(0, 6)).toEqual([-4, 140.1, 0, 4, 139.9, 0]);
    expect(() => buildRoadStrip(points, 0, [0])).toThrow(/window/);
    expect(() => buildRoadStrip(points, 0, [0, NaN])).toThrow(/crossfall/);
  });
});

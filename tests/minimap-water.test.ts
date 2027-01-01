/* Water on the in-game maps: the corner map and the road map draw the lakes and rivers the OpenStreetMap extract
 * carries (scripts/minimap.mjs), under the roads. The Fraser at Boston Bar and Shuswap Lake are the two places a
 * wrong source or a broken multipolygon stitch shows up first. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HIGHWAY_1_MAP } from '../src/ui/generated/highway-1-map';
import { MinimapData, type MapWater } from '../src/ui/minimap-data';

const data = new MinimapData(JSON.parse(readFileSync('public' + HIGHWAY_1_MAP.url, 'utf8')));

/** Even-odd point in a closed ring of plane metres. */
function inside(body: MapWater, x: number, y: number): boolean {
  let hit = false;
  for (const ring of body.rings) for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]!, yi = ring[i + 1]!, xj = ring[j]!, yj = ring[j + 1]!;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const at = (lon: number, lat: number) => [data.plane.x(lon), data.plane.y(lat)] as const;
const covering = (lon: number, lat: number) => { const [x, y] = at(lon, lat); return data.water.filter(body => x >= body.box[0] && x <= body.box[2] && y >= body.box[1] && y <= body.box[3]); };

describe('map water', () => {
  it('carries the rivers and lakes of the corridor, inside the map box', () => {
    expect(data.water.length).toBeGreaterThan(400);
    const vertices = data.water.reduce((n, body) => n + body.rings.reduce((m, r) => m + r.length / 2, 0), 0);
    expect(vertices).toBeGreaterThan(10_000);
    const bbox = [data.plane.x(-123.75), data.plane.y(48.95), data.plane.x(-113.7), data.plane.y(51.95)];
    for (const body of data.water) {
      expect(body.box[2]).toBeGreaterThanOrEqual(bbox[0]);
      expect(body.box[0]).toBeLessThanOrEqual(bbox[2]);
      expect(body.box[3]).toBeGreaterThanOrEqual(bbox[1]);
      expect(body.box[1]).toBeLessThanOrEqual(bbox[3]);
    }
  });

  it('draws the Fraser at Boston Bar as one long river ring', () => {
    const there = covering(-121.44, 49.85);
    expect(there.length).toBeGreaterThan(0);
    const river = there.reduce((best, body) => body.rings[0]!.length > best.rings[0]!.length ? body : best, there[0]!);
    expect(river.rings[0]!.length).toBeGreaterThan(2_000);
    // The canyon reach runs well over a degree of latitude.
    expect(river.box[3] - river.box[1]).toBeGreaterThan(100_000);
    expect(inside(river, ...at(-121.44, 49.85)) || inside(river, ...at(-121.45, 49.90))).toBe(true);
  });

  it('draws Shuswap Lake, which arrives as a multipolygon', () => {
    const there = covering(-119.05, 50.95);
    expect(there.length).toBeGreaterThan(0);
    const lake = there.reduce((best, body) => body.rings[0]!.length > best.rings[0]!.length ? body : best, there[0]!);
    // Stitched from its member ways: thousands of points across most of a degree, not one clipped fragment.
    expect(lake.rings[0]!.length).toBeGreaterThan(500);
    expect(lake.box[2] - lake.box[0]).toBeGreaterThan(20_000);
    expect(lake.box[3] - lake.box[1]).toBeGreaterThan(20_000);
  });
});

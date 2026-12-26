import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { creditsModule, routeCredits } from '../scripts/route-credits.mjs';
import { RACE_LEGS } from '../src/race/legs';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { HIGHWAY_1_MAP_ATTRIBUTION } from '../src/ui/generated/highway-1-map';
import { ROUTE_CREDITS } from '../src/ui/generated/route-credits';

describe('credits of the whole route (G19)', () => {
  it('are up to date with every section\'s package', () => {
    expect(readFileSync('src/ui/generated/route-credits.ts', 'utf8')).toBe(creditsModule());
    expect(ROUTE_CREDITS).toEqual(routeCredits());
  });
  it('name each province\'s edition of the road network, the elevation models and OpenStreetMap', () => {
    const all = ROUTE_CREDITS.join('\n');
    // Every province the road crosses, in road order.
    expect([...all.matchAll(/National Road Network, (.+?) edition [\d.]+/g)].map(m => m[1])).toEqual(['British Columbia', 'Alberta', 'Saskatchewan', 'Manitoba', 'Ontario', 'Quebec', 'New Brunswick', 'Prince Edward Island']);
    expect(all).toMatch(/© OpenStreetMap contributors.*Open Database License/);
    expect(all).toContain('Open Government Licence – Canada'); expect(all).toMatch(/MRDEM.*Copernicus WorldDEM-30/); expect(all).toMatch(/OpenMB/);
    expect(new Set(ROUTE_CREDITS).size).toBe(ROUTE_CREDITS.length); expect(RACE_LEGS.length).toBeGreaterThan(40);
    expect(FAR_TERRAIN_TILES.attribution).toMatch(/Open Government Licence.*Natural Resources Canada.*public domain/);
    expect(HIGHWAY_1_MAP_ATTRIBUTION.join('\n')).toMatch(/Canadian Geographical Names/);
  });
});

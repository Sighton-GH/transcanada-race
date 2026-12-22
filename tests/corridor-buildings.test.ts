/**
 * NRCan building footprints along the whole Highway 1 drive (tools/geodata/acquire_corridor_buildings.py,
 * docs/OSM-ROADSIDE.md): the corridor source files match their inventory, the Hope drive and
 * the Hope to Cache Creek section draw them, and the two sections that had no roadside step
 * (Hope to Cache Creek, Cache Creek to Kamloops) now have a valid, current one, found by route id.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readExtraBuildings, roadsideIsCurrent, validateConfig } from '../scripts/osm/build-roadside.mjs';
import { loadJson } from '../scripts/osm/roadside-common.mjs';
import { OSM_ROADSIDE_BY_ROUTE } from '../src/world/osm-roadside-routes';
import { HWY1_LEG_VEGETATION } from '../src/world/hwy1-vegetation';
import type { RoutePackage } from '../src/world/route';

const INVENTORY = 'assets/geodata/town-buildings/corridor-buildings-inventory.json';
const inventory = loadJson(INVENTORY) as {
  sourceSha256: string; license: string; attribution: string;
  routes: Record<string, { features: number; file: string | null; sha256?: string }>;
};

describe('NRCan building footprints along Highway 1', () => {
  it('keeps every corridor source file as its inventory records it', () => {
    expect(inventory.license).toBe('https://open.canada.ca/en/open-government-licence-canada');
    expect(inventory.attribution).toMatch(/Open Government Licence – Canada/);
    expect(Object.keys(inventory.routes)).toHaveLength(7);
    for (const [name, entry] of Object.entries(inventory.routes)) {
      if (!entry.file) { expect(entry.features).toBe(0); continue; }
      const bytes = readFileSync(entry.file);
      expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(entry.sha256);
      const data = JSON.parse(gunzipSync(bytes).toString('utf8')) as { crs: { properties: { name: string } }; features: Array<{ id: string; properties: { heightmax: number } }> };
      expect(data.crs.properties.name).toBe('EPSG:4617');
      expect(data.features).toHaveLength(entry.features);
      expect(new Set(data.features.map(f => f.id)).size).toBe(entry.features);
    }
    // NRCan's extraction covers the Lower Mainland, the Fraser Valley and Hope; the interior has none.
    expect(inventory.routes['hope-highway-1']!.features).toBeGreaterThan(12_000);
    expect(inventory.routes['hwy1-hope-cache-creek']!.features).toBeGreaterThan(1500);
  });

  it('has a valid, current roadside step for Hope to Cache Creek and Cache Creek to Kamloops', () => {
    for (const section of ['hope-cache-creek', 'cache-creek-kamloops']) {
      const path = `tools/osm/hwy1-${section}-roadside.json`, config = loadJson(path);
      const route = JSON.parse(readFileSync(config.routeFile, 'utf8')) as RoutePackage;
      expect(validateConfig(config, route, loadJson(config.vegetationFile))).toEqual([]);
      expect(roadsideIsCurrent(path)).toEqual({ ok: true, errors: [] });
      expect(OSM_ROADSIDE_BY_ROUTE[route.id]?.routeId).toBe(route.id);
      expect(HWY1_LEG_VEGETATION[route.id]).toBeDefined();
    }
  });

  it('draws the NRCan footprints from Hope into the Fraser Canyon', () => {
    const config = loadJson('tools/osm/hwy1-hope-cache-creek-roadside.json');
    const route = JSON.parse(readFileSync(config.routeFile, 'utf8')) as RoutePackage;
    const index = OSM_ROADSIDE_BY_ROUTE[route.id]!;
    expect(index.available).toBe(true);
    expect(index.osm).toBe(true);
    expect(index.counts.buildings).toBeGreaterThan(1500);
    expect(index.attribution).toMatch(/Open Government Licence – Canada/);
    const [extra] = readExtraBuildings(config);
    expect(extra.sha256).toBe(inventory.routes['hwy1-hope-cache-creek']!.sha256);
  });

  it('draws OpenStreetMap buildings on every section past the Fraser Canyon, where NRCan has none', () => {
    for (const section of ['cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff']) {
      const index = OSM_ROADSIDE_BY_ROUTE[loadJson(`tools/osm/hwy1-${section}-roadside.json`).routeId]!;
      expect(index.osm, section).toBe(true);
      expect(index.counts.buildings, section).toBeGreaterThan(100);
      expect(index.attribution, section).toMatch(/© OpenStreetMap contributors.*Open Database License/);
    }
  });

  it('draws the corridor footprints along the Hope drive as well as West Vancouver', () => {
    const index = OSM_ROADSIDE_BY_ROUTE['nrn-bc-hope-offline-v1']!;
    expect(index.available).toBe(true);
    expect(index.counts.buildings).toBeGreaterThan(12_000);
  });
});

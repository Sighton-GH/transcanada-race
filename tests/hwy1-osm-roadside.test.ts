/**
 * The OpenStreetMap roadside step of the Highway 1 sections from Kamloops to Banff
 * (tools/osm/hwy1-<section>-roadside.json): each config is valid against its route and
 * vegetation file, its generated module is current, and the runtime finds it by route id.
 * A synthetic Overpass answer (no Canadian geographic evidence) placed against the real
 * Golden to Banff route shows the compiler turns mapped buildings and land use into
 * roadside buildings and planting overrides for these sections.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, roadsideIsCurrent, validateConfig } from '../scripts/osm/build-roadside.mjs';
import { RouteLine, loadJson } from '../scripts/osm/roadside-common.mjs';
import { OSM_ROADSIDE_BY_ROUTE } from '../src/world/osm-roadside-routes';
import { HWY1_LEG_VEGETATION } from '../src/world/hwy1-vegetation';
import type { RoutePackage } from '../src/world/route';

const SECTIONS = ['kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff'];
const configOf = (section: string) => loadJson(`tools/osm/hwy1-${section}-roadside.json`);

describe('G19 OpenStreetMap roadside step for the sections to Banff', () => {
  it('has a valid, current config for every section, registered by route id', () => {
    for (const section of SECTIONS) {
      const config = configOf(section), route = JSON.parse(readFileSync(config.routeFile, 'utf8')) as RoutePackage;
      expect(validateConfig(config, route, loadJson(config.vegetationFile))).toEqual([]);
      expect(roadsideIsCurrent(`tools/osm/hwy1-${section}-roadside.json`)).toEqual({ ok: true, errors: [] });
      expect(OSM_ROADSIDE_BY_ROUTE[route.id]?.routeId).toBe(route.id);
      expect(HWY1_LEG_VEGETATION[route.id]).toBeDefined();
      expect(config.assetPrefix).toBe(`hwy1-${section}`);
    }
    // Recompiles all 84 pinned OSM chunks across four mapped sections. The
    // ordinary test timeout is not a gameplay or offline build budget.
  },120_000);

  it('turns mapped buildings and land use beside the road into buildings and planting', () => {
    const config = configOf('golden-banff'), route = JSON.parse(readFileSync(config.routeFile, 'utf8')) as RoutePackage, line = new RouteLine(route);
    const box = (c: number, l: number, h: number) => { const r = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => line.offset(c + a! * h, l + b! * h)); return [...r, r[0]!]; };
    const band = (from: number, to: number, near: number, far: number) => {
      const ring: { lat: number; lon: number }[] = [];
      for (let s = from; s <= to; s += 50) ring.push(line.offset(s, near));
      for (let s = to; s >= from; s -= 50) ring.push(line.offset(s, far));
      return [...ring, ring[0]!];
    };
    const raw = [{ schema: 'tcr-osm-raw/1', routeId: config.routeId, chunk: 0, fromM: 46000, toM: 52000, osmBase: '2026-12-21T00:00:00Z', name: 'chunk-007.json.gz',
      requestedAt: '2026-12-21T00:00:00Z', responseSha256: '0'.repeat(64), elements: [
        { type: 'way', id: 1, tags: { landuse: 'residential' }, geometry: band(49000, 50000, 15, 260) },
        { type: 'way', id: 2, tags: { building: 'house' }, geometry: box(49500, 60, 6) },
        { type: 'way', id: 3, tags: { building: 'yes', 'building:levels': '2' }, geometry: box(49700, -90, 8) },
      ] }];
    const out = compile(config, route, raw);
    expect(out.summary.available).toBe(true);
    expect(out.summary.buildings).toBe(2);
    expect(out.assetName).toMatch(/^hwy1-golden-banff-[0-9a-f]{16}\.json$/);
    const residential = (JSON.parse(out.moduleText.slice(out.moduleText.indexOf('= {') + 2, out.moduleText.lastIndexOf('}') + 1)) as { overrides: Array<{ fromM: number; profile: string }> }).overrides;
    expect(residential.some(o => o.profile === 'built-up-belt' && o.fromM >= 48900 && o.fromM < 50000)).toBe(true);
  });
});

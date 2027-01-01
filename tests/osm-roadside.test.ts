/**
 * The OpenStreetMap roadside pipeline (docs/OSM-ROADSIDE.md): the compiler on a synthetic
 * Overpass answer placed against the real Hope route, the runtime lookups, the planting
 * overrides and the building geometry. The saved responses themselves are checked by
 * `generated module matches`, which passes with or without them.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, readExtraBuildings, roadsideIsCurrent, smoothCells, validateConfig } from '../scripts/osm/build-roadside.mjs';
import { chunkQuery, chunks } from '../scripts/osm/fetch-roadside.mjs';
import { RouteLine, RouteProjector, loadJson, metresPerDegree, nad83csrsToWgs84 } from '../scripts/osm/roadside-common.mjs';
import { HOPE_HIGHWAY_1_VEGETATION } from '../src/world/generated/hope-highway-1-vegetation';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../src/world/generated/hope-highway-1-osm-roadside';
import { OsmRoadside, validateOsmRoadside, type OsmRoadsideData } from '../src/world/osm-roadside';
import { overrideAt, planRoadsideTrees, profileKeyAt, stretchAt } from '../src/world/roadside-vegetation';
import { buildingMeshes, nearBuilding, placeTileBuildings, triangulateFootprint, type PlacedBuilding } from '../src/world/roadside-buildings';
import { HOPE_PLANTING, plantTileTrees } from '../src/render/roadside-trees';
import { registerRoadLinks } from '../src/world/road-link-data';
import { WorldRoute, type RoutePackage } from '../src/world/route';
import type { SurfaceSampler } from '../src/world/surface-sampler';
import type { VegetationSpec } from '../src/world/vegetation-spec';

const CONFIG = loadJson('tools/osm/hope-highway-1-roadside.json');
const routeJson = JSON.parse(readFileSync(CONFIG.routeFile, 'utf8')) as RoutePackage;
const line = new RouteLine(routeJson);

/** A closed lon/lat ring of the area between two chainages and two lateral offsets. */
function band(fromM: number, toM: number, nearM: number, farM: number) {
  const ring: { lat: number; lon: number }[] = [];
  for (let s = fromM; s <= toM; s += 50) ring.push(line.offset(s, nearM));
  for (let s = toM; s >= fromM; s -= 50) ring.push(line.offset(s, farM));
  ring.push(ring[0]!);
  return ring;
}
function box(chainage: number, lateral: number, halfM: number) {
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => line.offset(chainage + a! * halfM, lateral + b! * halfM));
  return [...ring, ring[0]!];
}
const fixture = () => [{
  schema: 'tcr-osm-raw/1', routeId: CONFIG.routeId, chunk: 0, fromM: 0, toM: 6000, osmBase: '2026-12-20T00:00:00Z', name: 'chunk-000.json.gz',
  requestedAt: '2026-12-20T00:00:00Z', responseSha256: '0'.repeat(64),
  elements: [
    { type: 'way', id: 1, tags: { landuse: 'forest' }, geometry: band(2000, 3000, 15, 260) },
    { type: 'way', id: 2, tags: { natural: 'water' }, geometry: band(5000, 5500, -50, -320) },
    // Residential with a park cut out of it: the hole is not residential.
    { type: 'relation', id: 3, tags: { type: 'multipolygon', landuse: 'residential' }, members: [
      { type: 'way', ref: 30, role: 'outer', geometry: band(3500, 4500, 15, 260) },
      { type: 'way', ref: 31, role: 'inner', geometry: band(3900, 4100, 10, 270) },
    ] },
    { type: 'way', id: 4, tags: { leisure: 'park' }, geometry: band(3900, 4100, 10, 270) },
    { type: 'way', id: 10, tags: { building: 'house' }, geometry: box(4000.5, 80, 6) },
    { type: 'way', id: 11, tags: { building: 'yes', 'building:levels': '3' }, geometry: box(3700, 120, 9) },
    { type: 'way', id: 12, tags: { building: 'house' }, geometry: box(3800, 6, 5) },
    { type: 'way', id: 13, tags: { building: 'shed' }, geometry: box(3820, 90, 1) },
    { type: 'node', id: 20, lat: line.offset(4200, 70).lat, lon: line.offset(4200, 70).lon, tags: { amenity: 'fuel', brand: 'Test' } },
    { type: 'node', id: 21, lat: line.at(4600).lat, lon: line.at(4600).lon, tags: { highway: 'motorway_junction', ref: '4' } },
  ],
}];

describe('configuration and generated module', () => {
  it('the config is valid and names only profiles of the vegetation file', () => {
    expect(validateConfig(CONFIG, routeJson, loadJson('tools/vegetation/hope-highway-1.json'))).toEqual([]);
  });
  it('reads as sentences in Credits: a source that ends in a URL does not swallow the next source', () => {
    const text = HOPE_HIGHWAY_1_OSM_ROADSIDE.attribution;
    expect(text).toContain('https://www.openstreetmap.org/copyright.');
    expect(text).not.toMatch(/copyright\s+[A-Z]/);
    // Licence names take an en dash, as the federal ones already do.
    expect(text).not.toContain('Licence - ');
    expect(text).toContain('Licence \u2013 ');
  });
  it('generated module matches the saved responses (or says there are none)', () => {
    expect(roadsideIsCurrent()).toEqual({ ok: true, errors: [] });
  });
  it('every override of the generated module names a profile the planner knows', () => {
    for (const o of HOPE_HIGHWAY_1_OSM_ROADSIDE.overrides) expect(Object.hasOwn(HOPE_HIGHWAY_1_VEGETATION.profiles, o.profile)).toBe(true);
    expect(HOPE_PLANTING.overrides ?? []).toEqual(HOPE_HIGHWAY_1_OSM_ROADSIDE.available ? HOPE_HIGHWAY_1_OSM_ROADSIDE.overrides : []);
  });
  it('rejects a profile the vegetation file does not define and a missing attribution', () => {
    const bad = structuredClone(CONFIG);
    bad.regions[0].profiles.forest = 'jungle';
    bad.attribution = 'Some map';
    const errors = validateConfig(bad, routeJson, loadJson('tools/vegetation/hope-highway-1.json')).join('\n');
    expect(errors).toMatch(/jungle/);
    expect(errors).toMatch(/OpenStreetMap contributors/);
  });
});

describe('Overpass queries', () => {
  it('covers the whole route in chunks and asks only for the corridor', () => {
    const list = chunks(CONFIG, line);
    expect(list[0]!.fromM).toBe(0);
    expect(list.at(-1)!.toM).toBeCloseTo(line.length, 6);
    for (let i = 1; i < list.length; i++) expect(list[i]!.fromM).toBe(list[i - 1]!.toM);
    const query = chunkQuery(CONFIG, line.polyline(0, 6000, CONFIG.fetch.polylineStepM));
    expect(query).toMatch(/^\[out:json\]/);
    expect(query.match(/around:450,/g)).toHaveLength(3);
    expect(query).toMatch(/way\.w\["building"\]/);
    expect(query).toMatch(/out geom qt;$/);
  });
});

describe('compiler on a synthetic answer', () => {
  const out = compile(CONFIG, routeJson, fixture());
  const data = JSON.parse(out.assetText!) as OsmRoadsideData;
  const moduleBody = JSON.parse(out.moduleText.slice(out.moduleText.indexOf('= ') + 2, out.moduleText.lastIndexOf(';')));

  it('picks the mapped land use per side and keeps the modelled stretch elsewhere', () => {
    const spec: VegetationSpec = { ...HOPE_HIGHWAY_1_VEGETATION, overrides: moduleBody.overrides };
    expect(profileKeyAt(spec, 2500, 1)).toBe('coastal-conifer-forest');
    expect(overrideAt(spec, 2500, 1)).toMatchObject({ side: 1 });
    expect(profileKeyAt(spec, 5250, -1)).toBe('open-water');
    expect(profileKeyAt(spec, 3700, 1)).toBe('built-up-belt');
    expect(profileKeyAt(spec, 4000, 1)).toBe('open-grass');
    // Nothing mapped: the modelled stretch.
    expect(overrideAt(spec, 2500, -1)).toBeUndefined();
    expect(profileKeyAt(spec, 2500, -1)).toBe(stretchAt(spec, 2500).left);
    expect(overrideAt(spec, 90_000, 1)).toBeUndefined();
  });
  it('plants nothing beside mapped water and the profile the land use names', () => {
    const spec: VegetationSpec = { ...HOPE_HIGHWAY_1_VEGETATION, overrides: moduleBody.overrides };
    expect(planRoadsideTrees(spec, 5100, 5400).filter(t => t.side < 0)).toHaveLength(0);
    expect(planRoadsideTrees(HOPE_HIGHWAY_1_VEGETATION, 5100, 5400).filter(t => t.side < 0).length).toBeGreaterThan(10);
  });
  it('records water beside the road as lateral intervals', () => {
    validateOsmRoadside(data, CONFIG.routeId);
    const osm = new OsmRoadside(data);
    expect(osm.waterAt(5250, -150)).toBe(true);
    expect(osm.waterAt(5250, 150)).toBe(false);
    expect(osm.waterAt(5250, -20)).toBe(false);
    expect(osm.waterAt(2500, -150)).toBe(false);
  });
  it('keeps buildings near the road with their heights and drops tiny or road-side ones', () => {
    const osm = new OsmRoadside(data);
    const ids = osm.buildingsIn(0, 10_000).map(b => b.id);
    expect(ids.sort()).toEqual(['w10', 'w11']);
    const [three] = osm.buildingsIn(3600, 3750);
    expect(three!.heightM).toBeCloseTo(3 * CONFIG.buildings.levelHeightM + CONFIG.buildings.roofAllowanceM, 6);
    expect(osm.buildingsIn(3990, 4010)[0]!.heightM).toBe(CONFIG.buildings.heightByType.house);
    expect(out.summary.buildings).toBe(2);
  });
  it('lists fuel stations and motorway junctions for review only', () => {
    expect(out.report.fuelStations).toEqual([expect.objectContaining({ osm: 'node/20', brand: 'Test' })]);
    expect(out.report.fuelStations[0].chainageM).toBeCloseTo(4200, -1);
    expect(out.report.motorwayJunctions).toEqual([expect.objectContaining({ ref: '4' })]);
  });
  it('is deterministic and names its file by content', () => {
    const again = compile(CONFIG, routeJson, fixture());
    expect(again.assetText).toBe(out.assetText);
    expect(again.moduleText).toBe(out.moduleText);
    expect(out.assetName).toMatch(/^hope-highway-1-[0-9a-f]{16}\.json$/);
    expect(moduleBody.asset.url).toBe(`/world/osm-roadside/${out.assetName}`);
    expect(moduleBody.attribution).toMatch(/© OpenStreetMap contributors/);
  });
  it('projects lon/lat back to the chainage and side it came from', () => {
    const projector = new RouteProjector(line);
    for (const [s, l] of [[1000, 40], [60_000, -75], [150_000, 120]] as const) {
      const p = line.offset(s, l), at = projector.project(p.lon, p.lat)!;
      expect(at.chainage).toBeCloseTo(s, -1);
      expect(at.lateral).toBeCloseTo(l, 0);
    }
  });
  it('smooths single-cell flicker only', () => {
    expect(smoothCells(['forest', 'grass', 'forest', 'forest', null, null, 'grass', 'grass'])).toEqual(['forest', 'forest', 'forest', 'forest', null, null, 'grass', 'grass']);
  });
});

describe('open building footprints beside the road', () => {
  const extras = readExtraBuildings(CONFIG);
  it('converts NAD83(CSRS) to WGS 84 as PROJ does (pyproj 3.7, "NAD83(CSRS) to WGS 84 (2)")', () => {
    for (const [lon, lat, east, north] of [
      [-123.27, 49.37, -123.27001543090641, 49.370005659068916], [-123.15, 49.34, -123.15001540339297, 49.34000567156493],
      [-121.44, 49.38, -121.44001512903708, 49.38000586990951], [-122.5, 49.1, -122.50001523290064, 49.100005734794124],
    ] as const) {
      const p = nad83csrsToWgs84(lon, lat), k = metresPerDegree(lat);
      expect(Math.abs(p.lon - east) * k.lon).toBeLessThan(1e-4);
      expect(Math.abs(p.lat - north) * k.lat).toBeLessThan(1e-4);
    }
  });
  it('reads the NRCan West Vancouver and corridor footprints and converts them to WGS 84', () => {
    expect(extras).toHaveLength(2);
    for (const extra of extras) expect(extra.operation).toMatch(/^NAD83\(CSRS\) to WGS 84 \(2\)/);
    expect(extras[0].file).toMatch(/west-vancouver-source/);
    expect(extras[0].buildings.length).toBeGreaterThan(2000);
    expect(extras[1].file).toMatch(/hope-highway-1-nrcan-corridor-source/);
    expect(extras[1].buildings.length).toBeGreaterThan(12_000);
    // The corridor file leaves out footprints already in the West Vancouver file.
    const west = new Set(extras[0].buildings.map((b: { id: string }) => b.id));
    expect(extras[1].buildings.some((b: { id: string }) => west.has(b.id))).toBe(false);
  });
  it('draws them at their LiDAR heights and credits the licence', () => {
    const out = compile(CONFIG, routeJson, [], extras), data = JSON.parse(out.assetText!) as OsmRoadsideData;
    validateOsmRoadside(data, CONFIG.routeId);
    expect(data.attribution).toMatch(/Open Government Licence – Canada/);
    expect(data.attribution).not.toMatch(/OpenStreetMap/);
    expect(out.summary.osm).toBe(false);
    expect(data.buildings.length).toBeGreaterThan(12_000);
    // From West Vancouver to Hope: the NRCan corridor footprints reach the end of the drive.
    expect(Math.max(...data.buildings.map(b => b[1]))).toBeGreaterThan(160_000);
    const length = routeJson.points.at(-1)!.chainage;
    for (const [id, chainage, height] of data.buildings) {
      expect(id).toMatch(/^n[0-9a-f]{12}$/);
      expect(chainage).toBeLessThan(length);
      expect(height).toBeGreaterThanOrEqual(2.5);
      expect(height).toBeLessThanOrEqual(60);
    }
  });
  it('leaves out an OSM building that is the same as a preferred footprint', () => {
    const data = JSON.parse(compile(CONFIG, routeJson, [], extras).assetText!) as OsmRoadsideData;
    const [, , , ring] = data.buildings[Math.floor(data.buildings.length / 2)]!;
    const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push({ lon: ring[i]!, lat: ring[i + 1]! });
    const raw = fixture();
    raw[0]!.elements.push({ type: 'way', id: 77, tags: { building: 'house' }, geometry: [...pts, pts[0]!] } as never);
    const both = JSON.parse(compile(CONFIG, routeJson, raw, extras).assetText!) as OsmRoadsideData;
    expect(both.buildings.some(b => b[0] === 'w77')).toBe(false);
    expect(both.buildings.some(b => b[0] === 'w10')).toBe(true);
    expect(both.attribution).toMatch(/OpenStreetMap contributors/);
    expect(both.attribution).toMatch(/Open Government Licence/);
  });
});

describe('runtime file checks', () => {
  const data = JSON.parse(compile(CONFIG, routeJson, fixture()).assetText!) as OsmRoadsideData;
  it('rejects another route, a missing attribution and unordered buildings', () => {
    expect(() => validateOsmRoadside({ ...data, routeId: 'other' }, CONFIG.routeId)).toThrow(/not nrn-bc-hope/);
    expect(() => validateOsmRoadside({ ...data, attribution: 'x' }, CONFIG.routeId)).toThrow(/attribution/);
    expect(() => validateOsmRoadside({ ...data, buildings: [...data.buildings].reverse() }, CONFIG.routeId)).toThrow(/malformed/);
  });
});

describe('building geometry', () => {
  const route = new WorldRoute(routeJson);
  const flat = (drop = 0) => ({
    sample: (x: number, z: number) => {
      const p = route.project(x, z, undefined, 600);
      return { height: route.sample(p.chainage).y - drop, normal: { x: 0, y: 1, z: 0 }, surfaceIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const };
    },
  }) as unknown as SurfaceSampler;
  const osm = new OsmRoadside(JSON.parse(compile(CONFIG, routeJson, fixture()).assetText!) as OsmRoadsideData);

  it('triangulates an L-shaped roof without leaving or covering area', () => {
    const ring = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 4 }, { x: 4, z: 4 }, { x: 4, z: 10 }, { x: 0, z: 10 }];
    const tris = triangulateFootprint(ring);
    expect(tris).toHaveLength(12);
    let area = 0;
    for (let i = 0; i < tris.length; i += 3) {
      const a = ring[tris[i]!]!, b = ring[tris[i + 1]!]!, c = ring[tris[i + 2]!]!;
      area += ((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
    }
    expect(area).toBeCloseTo(64, 9);
  });
  it('keeps buildings off the mapped ramps and crossroads', () => {
    const drops: Record<string, number> = {}, placed = placeTileBuildings({ route, osm, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500], drops });
    // One of the made-up houses stands on the real ramp of exit 4.
    expect(placed.map(b => b.id)).toEqual(['w11']);
    expect(drops.interchange).toBe(1);
  });
  it('stands buildings on the ground beside the road, clear of the verge, with walls and a roof', () => {
    // The made-up houses, without the real roads there.
    registerRoadLinks({ routeId: route.id, groups: null });
    const drops: Record<string, number> = {};
    const placed = placeTileBuildings({ route, osm, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500], drops });
    expect(placed.map(b => b.id).sort()).toEqual(['w10', 'w11']);
    const tall = placed.find(b => b.id === 'w11')!;
    // Height above the lowest corner, plus the 0.5 m sink. Three storeys and a roof (10.5 m), kept to the tallest house (building-kinds.ts).
    expect(tall.topY - tall.baseY).toBeCloseTo(10.2 + .5, 6);
    const { walls, roofs } = buildingMeshes(placed, { x: 0, y: 0, z: 0 });
    expect(walls.indices.length).toBe(2 * 4 * 6);
    expect(roofs.indices.length).toBe(2 * 2 * 3);
    expect(walls.uvs.length).toBe(walls.positions.length / 3 * 2);
    expect(roofs.uvs.length).toBe(roofs.positions.length / 3 * 2);
    for (const b of placed) for (const p of b.ring) {
      const at = route.project(p.x, p.z, 3800, 600);
      expect(at.distance).toBeGreaterThan(at.sample.width / 2 + 10);
    }
  });
  it('drops a building over missing ground and on a cliff', () => {
    const none = { sample: () => undefined } as unknown as SurfaceSampler, drops: Record<string, number> = {};
    expect(placeTileBuildings({ route, osm, sampler: none, anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500], drops })).toHaveLength(0);
    expect(drops['no-ground']).toBe(2);
    const cliff = { sample: (x: number) => ({ height: x * 3, normal: { x: 0, y: 1, z: 0 } }) } as unknown as SurfaceSampler, steep: Record<string, number> = {};
    expect(placeTileBuildings({ route, osm, sampler: cliff, anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500], drops: steep })).toHaveLength(0);
    expect(steep.slope).toBe(2);
  });
  it('keeps trees out of buildings and out of mapped water', () => {
    const spec: VegetationSpec = { ...HOPE_HIGHWAY_1_VEGETATION, profiles: { ...HOPE_HIGHWAY_1_VEGETATION.profiles } };
    const buildings = placeTileBuildings({ route, osm, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500] });
    const drops: Record<string, number> = {};
    const trees = plantTileTrees({ route, spec, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 5600], cardsPerTree: 3, osm, buildings, drops });
    for (const t of trees) {
      expect(nearBuilding(buildings, t.x, t.z, 2.4)).toBe(false);
      const p = route.project(t.x, t.z, 4300, 2000);
      expect(osm.waterAt(p.chainage, p.lateral)).toBe(false);
    }
    expect(drops.water ?? 0).toBeGreaterThan(0);
    const without = plantTileTrees({ route, spec, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 5600], cardsPerTree: 3 });
    expect(trees.length).toBeLessThan(without.length);
  });
  it('a building touching the verge is left out', () => {
    const p = line.offset(3300, 18), q = line.offset(3330, 40);
    const near: PlacedBuilding[] = [];
    const nearOsm = new OsmRoadside({ ...osm.data, buildings: [['w99', 3315, 6, [p.lon, p.lat, q.lon, p.lat, q.lon, q.lat, p.lon, q.lat]]] });
    const drops: Record<string, number> = {};
    near.push(...placeTileBuildings({ route, osm: nearOsm, sampler: flat(), anchor: { x: 0, y: 0, z: 0 }, interval: [3000, 4500], drops }));
    expect(near).toHaveLength(0);
    expect(drops.pavement).toBe(1);
  });
});

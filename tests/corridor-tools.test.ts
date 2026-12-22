import { describe, expect, it } from 'vitest';
import { compareSections, corridorIsCurrent, directionalLanes, lanesFromOverpass, loadJson, validateCorridor } from '../scripts/corridor-sections.mjs';
import { HOPE_LANE_SECTIONS } from '../src/world/highway-lanes';

const M_PER_DEG = Math.PI / 180 * 6371008.8;
const origin = { lat: 49, lon: -123, height: 0 };
// A straight 3 km route heading north, one point every 10 m.
const route = { id: 'test-route', origin, points: Array.from({ length: 301 }, (_, i) => ({ lat: origin.lat + i * 10 / M_PER_DEG, lon: origin.lon, height: 0, chainage: i * 10, width: 9 })) };
const lonAt = (east: number) => origin.lon + east / (M_PER_DEG * Math.cos(origin.lat * Math.PI / 180));
const way = (id: number, tags: Record<string, string>, from: number, to: number, east: number) => ({
  type: 'way', id, tags, geometry: Array.from({ length: 11 }, (_, i) => ({ lat: origin.lat + (from + (to - from) * i / 10) / M_PER_DEG, lon: lonAt(east) })),
});

describe('corridor generator', () => {
  it('keeps the generated Hope corridor module in step with its JSON file', () => {
    expect(corridorIsCurrent()).toEqual({ ok: true, errors: [] });
    expect(HOPE_LANE_SECTIONS.length).toBeGreaterThan(0);
  });

  it('rejects overlapping, unsupported or unsourced corridor data', () => {
    const spec = loadJson('tools/corridor/hope-highway-1.json');
    const hope = loadJson(spec.routeFile);
    expect(validateCorridor(spec, hope)).toEqual([]);
    const broken = structuredClone(spec);
    broken.laneSections[1].fromM = broken.laneSections[0].fromM + 10;
    broken.laneSections[2].lanes = 9;
    broken.laneSections[0].evidence = '';
    broken.median.kind = 'grass';
    const errors = validateCorridor(broken, hope).join('\n');
    expect(errors).toMatch(/laneSections\[1\] overlaps/);
    expect(errors).toMatch(/laneSections\[2\]\.lanes/);
    expect(errors).toMatch(/laneSections\[0\]\.evidence/);
    expect(errors).toMatch(/median\.kind/);
    expect(validateCorridor({ ...spec, routeId: 'other' }, hope).join()).toMatch(/does not match/);
  });

  it('rejects misplaced or unsourced interchanges', () => {
    const spec = loadJson('tools/corridor/hope-highway-1.json');
    const hope = loadJson(spec.routeFile);
    expect(spec.interchanges.length).toBeGreaterThan(0);
    const broken = structuredClone(spec);
    // Work on the full diamonds only, so the ramp-count rule below applies to each.
    broken.interchanges = broken.interchanges.filter((i: { type: string }) => i.type === 'diamond');
    broken.interchanges[0].crossing = 'under';
    broken.interchanges[0].evidence = '';
    broken.interchanges[1].ramps[0].goreM = broken.interchanges[1].chainageM - 100;
    broken.interchanges[2].ramps.pop();
    broken.interchanges[3].chainageM = broken.interchanges[2].chainageM;
    const errors = validateCorridor(broken, hope).join('\n');
    expect(errors).toMatch(/interchanges\[0\]\.crossing/);
    expect(errors).toMatch(/interchanges\[0\]\.evidence/);
    expect(errors).toMatch(/interchanges\[1\]\.ramps\[0\].*220 to 1000 m/);
    expect(errors).toMatch(/interchanges\[2\]: a diamond has four ramps/);
    expect(errors).toMatch(/interchanges\[3\].*(overlaps|out of order|gore)/);
  });

  it('reads through lanes per direction from OSM tags', () => {
    expect(directionalLanes({ highway: 'motorway', lanes: '4' })).toBe(4);
    expect(directionalLanes({ highway: 'trunk', oneway: 'yes', lanes: '3' })).toBe(3);
    expect(directionalLanes({ highway: 'trunk', lanes: '4', 'lanes:forward': '2' })).toBe(2);
    expect(directionalLanes({ highway: 'trunk', lanes: '4' })).toBeNull();
  });

  it('suggests lane sections from an Overpass result and ignores ramps and crossings', () => {
    const overpass = { elements: [
      way(1, { highway: 'motorway', lanes: '2' }, 0, 3000, 6),
      way(2, { highway: 'motorway', lanes: '3' }, 800, 2400, 6),
      way(3, { highway: 'motorway', lanes: '4' }, 1500, 1600, 6), // a 100 m merge lane
      way(4, { highway: 'motorway', lanes: '2' }, 3000, 0, -14), // the other direction
      { type: 'way', id: 5, tags: { highway: 'motorway', lanes: '6' }, geometry: [{ lat: origin.lat + 1000 / M_PER_DEG, lon: lonAt(-30) }, { lat: origin.lat + 1000 / M_PER_DEG, lon: lonAt(30) }] },
      way(6, { highway: 'motorway_link', lanes: '1' }, 200, 400, 10),
    ] };
    const result = lanesFromOverpass(route, overpass, { minRunM: 300 });
    expect(result.laneSections).toHaveLength(1);
    const [section] = result.laneSections;
    expect(section.lanes).toBe(3);
    expect(Math.abs(section.fromM - 800)).toBeLessThanOrEqual(20);
    expect(Math.abs(section.toM - 2400)).toBeLessThanOrEqual(20);
    expect(section.osmWays).toContain(2);
    expect(section.osmWays).not.toContain(5);
    expect(result.against).toEqual([]);
    expect(result.unmapped.against).toEqual([]);
    expect(compareSections([{ fromM: 700, toM: 2500, lanes: 4, place: 'Somewhere', evidence: 'x' }], result.laneSections)[0]).toMatch(/differs: Somewhere/);
  });
});

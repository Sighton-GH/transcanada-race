import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_TEXTURES as SCRIPT_TEXTURES, loadJson, sceneryIsCurrent, validateScenery, fillLevel } from '../scripts/canyon-scenery.mjs';
import { FOLIAGE_SPECIES } from '../src/render/coastal-foliage';
import { RIVER_OUTER_M, inRiverWater, riverLevelAt, riverSurfacesForTile, sceneryFor, zoneAt } from '../src/world/canyon-scenery';
import { HWY1_HOPE_CACHE_CREEK_SCENERY as SPEC } from '../src/world/generated/hwy1-hope-cache-creek-scenery';
import { groundCoverGroups, groundMaterialAt, HILL, HILL_WIDE } from '../src/world/ground-cover';
import { WorldRoute, type RoutePackage } from '../src/world/route';
import { GROUND_TEXTURES } from '../src/world/scenery-spec';
import { TREE_SPECIES } from '../src/world/vegetation-spec';

const SPEC_FILE = 'tools/scenery/hwy1-hope-cache-creek.json';
const routeData = JSON.parse(readFileSync(loadJson(SPEC_FILE).routeFile as string, 'utf8')) as RoutePackage;
const route = new WorldRoute(routeData);
const up = { x: 0, y: 1, z: 0 };
const at = (chainage: number, extra: Partial<Parameters<typeof groundMaterialAt>[1]> = {}) => ({ chainage, lateralM: 300, aboveRoadM: 50, halfWidthM: 5, x: 1000.3, z: 2000.7, ...extra });
/** A face of the given slope (degrees) whose downhill side faces north (+z) or south. */
const face = (slopeDeg: number, north: boolean) => { const r = slopeDeg * Math.PI / 180; return { x: 0, y: Math.cos(r), z: (north ? 1 : -1) * Math.sin(r) }; };

describe('G19/G24 canyon scenery of the Hope to Cache Creek leg', () => {
  it('keeps the generated module in step with its JSON file and validates the file', () => {
    expect(sceneryIsCurrent(SPEC_FILE)).toEqual({ ok: true, errors: [] });
    expect(SCRIPT_TEXTURES).toEqual([...GROUND_TEXTURES]);
    const spec = loadJson(SPEC_FILE), route = loadJson(spec.routeFile);
    expect(validateScenery(spec, route)).toEqual([]);
    const broken = { ...spec, stretches: [{ ...spec.stretches[0], zone: 'jungle' }, ...spec.stretches.slice(1)], rivers: [{ ...spec.rivers[1], side: 0, fromM: 90000, toM: 90500 }] };
    const errors = validateScenery(broken, route).join('\n');
    expect(errors).toMatch(/unknown zone jungle/);
    expect(errors).toMatch(/not at a bridge/);
    expect(sceneryFor(routeData.id)).toBe(SPEC);
    expect(sceneryFor('nrn-bc-hope-offline-v1')).toBeUndefined();
  });

  it('chooses the zone by chainage and mixes neighbouring zones only near a boundary', () => {
    expect(zoneAt(SPEC, 10000, .5)).toBe(SPEC.zones['coastal-canyon']);
    expect(zoneAt(SPEC, 120000, .01)).toBe(SPEC.zones['pine-grass']);
    expect(zoneAt(SPEC, 185000, .99)).toBe(SPEC.zones.sagebrush);
    // At the boundary itself half the faces belong to each side.
    expect(zoneAt(SPEC, 150000 - 1, .1)).toBe(SPEC.zones.sagebrush);
    expect(zoneAt(SPEC, 150000 - 1, .9)).toBe(SPEC.zones['pine-grass']);
  });

  it('covers steep faces and road cuts with rock, sunny dry slopes with grass, shady ones with open forest', () => {
    expect(groundMaterialAt(SPEC, at(120000), up)).toBe('dry-grass');
    expect(groundMaterialAt(SPEC, at(120000), face(60, false))).toBe('interior-rock');
    expect(groundMaterialAt(SPEC, at(120000), face(20, true))).toBe('open-forest');
    expect(groundMaterialAt(SPEC, at(120000), face(20, false))).toBe('dry-grass');
    expect(groundMaterialAt(SPEC, at(180000), up)).toBe('sagebrush-steppe');
    expect(groundMaterialAt(SPEC, at(10000), face(25, false))).toBe('canyon-forest');
    // A 34 degree face is forest far from the road, but bare rock where the road is cut into it.
    expect(groundMaterialAt(SPEC, at(10000), face(34, true))).toBe('canyon-forest');
    expect(groundMaterialAt(SPEC, at(10000, { lateralM: -20, aboveRoadM: 6 }), face(34, true))).toBe('coast-rock');
    // The fill slope below the road is not a cut.
    expect(groundMaterialAt(SPEC, at(10000, { lateralM: -20, aboveRoadM: -6 }), face(34, true))).toBe('canyon-forest');
  });

  it('assigns every terrain face of a tile to exactly one ground material', () => {
    const s = route.sample(120000), nx = Math.cos(s.heading), nz = -Math.sin(s.heading), positions: number[] = [], indices: number[] = [];
    // A 9 x 5 grid on the left side, rising steeply away from the road.
    for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
      const along = (i - 4) * 40, lateral = -(30 + j * 40), t = route.sample(120000 + along);
      positions.push(t.x + nx * lateral, s.y + j * j * 9, t.z + nz * lateral);
    }
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; indices.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); }
    const groups = groundCoverGroups(SPEC, route, positions, indices, { x: 0, y: 0, z: 0 }, [119000, 121000]);
    // Every face is drawn: near the road with one ground material, far from it as hillside, and where they meet as both.
    const faces = (keep: (key: string) => boolean) => Object.entries(groups).filter(([key]) => keep(key)).flatMap(([, g]) => Array.from({ length: g.length / 3 }, (_, i) => g.slice(i * 3, i * 3 + 3).join())), hill = faces(key => key === HILL || key === HILL_WIDE), near = faces(key => key !== HILL && key !== HILL_WIDE);
    expect(new Set(near).size).toBe(near.length); expect(new Set(hill).size).toBe(hill.length); expect(new Set([...near, ...hill]).size).toBe(indices.length / 3);
    expect(Object.keys(groups).every(key => key in SPEC.materials || key === HILL || key === HILL_WIDE)).toBe(true);
    // The part of the grid far from the road is hillside, the part beside it is not.
    expect(Object.keys(groups).some(key => key in SPEC.materials)).toBe(true);
    expect(Object.keys(groups).length).toBeGreaterThan(1);
  });

  it('cuts blasted rock beside the road in the canyon, and grassed earth where a zone says its cuts are earth', () => {
    const cut = at(120000, { lateralM: 20, aboveRoadM: 6 }), earth = { ...SPEC, zones: Object.fromEntries(Object.entries(SPEC.zones).map(([key, zone]) => [key, { ...zone, rockSlopeDeg: 50, talusSlopeDeg: 48, cutSlopeDeg: 46 }])) };
    expect(groundMaterialAt(SPEC, cut, face(40, false))).toBe('interior-rock');
    expect(groundMaterialAt(earth, cut, face(40, false))).toBe('dry-grass');
    expect(groundMaterialAt(earth, cut, face(47, false))).toBe('interior-rock');
  });

  it('leaves no loose faces of another ground on a bank', () => {
    const s = route.sample(120000), nx = Math.cos(s.heading), nz = -Math.sin(s.heading), positions: number[] = [], indices: number[] = [];
    // Level grass in squares of 10 m, 60 to 140 m from the road, with one point raised: six steep faces, then a whole ridge of them.
    const build = (raised: (i: number, j: number) => boolean) => { positions.length = indices.length = 0; for (let i = 0; i < 30; i++) for (let j = 0; j < 9; j++) { const t = route.sample(120000 + (i - 15) * 10), lateral = 60 + j * 10; positions.push(t.x + nx * lateral, s.y + (raised(i, j) ? 30 : 0), t.z + nz * lateral); } for (let i = 0; i < 29; i++) for (let j = 0; j < 8; j++) { const a = i * 9 + j; indices.push(a, a + 1, a + 9, a + 1, a + 10, a + 9); } return groundCoverGroups(SPEC, route, positions, indices, { x: 0, y: 0, z: 0 }, [119800, 120200]); };
    expect(build((i, j) => i === 15 && j === 4)['interior-rock']).toBeUndefined();
    expect(build((_, j) => j === 4)['interior-rock']!.length / 3).toBeGreaterThan(50);
    // A north slope is in the shade high on the hillside, not on the bank beside the road.
    expect(groundMaterialAt(SPEC, at(120000, { lateralM: 40, aboveRoadM: 8 }), face(20, true))).toBe('dry-grass');
  });

  it('derives river levels that never rise downstream and stay below the road', () => {
    const levels = SPEC.riverLevels.flatMap(r => r.stations).filter(s => s[1] !== null).map(s => [s[0], s[1]!] as const).sort((a, b) => a[0] - b[0]);
    expect(levels.length).toBeGreaterThan(2000);
    for (let i = 1; i < levels.length; i++) expect(levels[i]![1]).toBeGreaterThanOrEqual(levels[i - 1]![1] - 1e-6);
    for (const [chainage, height] of levels) expect(height).toBeLessThanOrEqual(route.sample(chainage).height - 7.5);
    // Hell's Gate and Spences Bridge have water; the stretch near Ashcroft, out of the terrain's reach, has none.
    expect(riverLevelAt(SPEC, 53800)?.run.name).toBe('Fraser River');
    expect(riverLevelAt(SPEC, 140000)?.run.tone).toBe('clear');
    expect(riverLevelAt(SPEC, 180000)).toBeNull();
  });

  it('fills a valley cross-section to the river width', () => {
    const v = [[0, 50], [100, 10], [200, 0], [300, 10], [400, 50]] as const;
    const fill = fillLevel(v.map(p => [...p]), 100);
    expect(fill.floor).toBe(0);
    expect(fill.channel).toBe(200);
    expect(fill.level).toBeCloseTo(5, 0);
  });

  it('lays river water flat on the river side, below the road, upward facing', () => {
    const anchor = route.sample(53000), tile = riverSurfacesForTile(SPEC, route, route.frame, anchor, [52800, 55000]);
    expect(tile.map(t => t.tone)).toEqual(['silty']);
    const { positions, indices } = tile[0]!;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]! + anchor.x, y = positions[i + 1]! + anchor.y, z = positions[i + 2]! + anchor.z;
      const p = route.project(x, z, 53900, 2000);
      expect(p.lateral).toBeLessThan(0);
      expect(Math.abs(p.lateral)).toBeLessThanOrEqual(RIVER_OUTER_M + 1);
      expect(y).toBeLessThan(p.sample.y - 7);
    }
    let up = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3];
      const e1 = [positions[b]! - positions[a]!, positions[b + 2]! - positions[a + 2]!], e2 = [positions[c]! - positions[a]!, positions[c + 2]! - positions[a + 2]!];
      // y component of (e1 x e2): z1*x2 - x1*z2 > 0 faces up. A row may fold on a tight bend.
      if (e1[1]! * e2[0]! - e1[0]! * e2[1]! > 0) up++;
    }
    expect(up / (indices.length / 3)).toBeGreaterThan(.97);
    // At a bridge the water passes under the deck to both sides.
    const bridge = riverSurfacesForTile(SPEC, route, route.frame, route.sample(42900), [42000, 44000]);
    expect(bridge.length).toBe(1);
    const lateral = (i: number) => route.project(bridge[0]!.positions[i]! + route.sample(42900).x, bridge[0]!.positions[i + 2]! + route.sample(42900).z, 42900, 1500).lateral;
    const sides = new Set<number>();
    for (let i = 0; i < bridge[0]!.positions.length; i += 3) sides.add(Math.sign(Math.round(lateral(i))));
    expect(sides.has(1) && sides.has(-1)).toBe(true);
  });

  it('keeps trees out of the drawn river only', () => {
    const level = riverLevelAt(SPEC, 53800)!, s = route.sample(53800), lateral = level.channelM;
    const x = s.x + Math.cos(s.heading) * lateral, z = s.z - Math.sin(s.heading) * lateral;
    const g = route.frame.toGlobal({ x, y: s.y, z }), waterY = route.frame.toLocal({ lat: g.lat, lon: g.lon, height: level.heightM }).y;
    expect(inRiverWater(SPEC, route, x, z, waterY - 1, 53800)).toBe(true);
    expect(inRiverWater(SPEC, route, x, z, waterY + 20, 53800)).toBe(false);
    const other = { x: s.x - Math.cos(s.heading) * lateral, z: s.z + Math.sin(s.heading) * lateral };
    expect(inRiverWater(SPEC, route, other.x, other.z, waterY - 1, 53800)).toBe(false);
  });

  it('adds the interior pine and sagebrush cards after the coastal set', () => {
    expect(FOLIAGE_SPECIES.map(s => s.key)).toEqual([...TREE_SPECIES]);
    expect(FOLIAGE_SPECIES.slice(0, 8).map(s => s.key)).toEqual(['western-red-cedar', 'douglas-fir', 'veteran-red-cedar', 'western-hemlock', 'bigleaf-maple', 'black-cottonwood', 'red-alder', 'lombardy-poplar']);
    const sage = FOLIAGE_SPECIES.find(s => s.key === 'big-sagebrush')!;
    expect(sage.trunkShare).toBeLessThan(.2);
    expect(FOLIAGE_SPECIES.find(s => s.key === 'ponderosa-pine')!.kind).toBe('conifer');
  });
});

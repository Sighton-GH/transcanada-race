/**
 * Companion files of the forty sections beyond Banff (scripts/section-companions.mjs): planting,
 * ground, roadside land use, buildings and fuel stops. Checks that every file is current, that
 * each region is planted as the country is, that nothing stands on either carriageway or in the
 * median, that tiles keep their building limits, that stops suit the cars' range, and that a
 * section registered long after the start is found by every lookup and drawn with its own ground.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { RouteLine, RouteProjector, metresPerDegree } from '../scripts/osm/roadside-common.mjs';
import { STATION_JOIN_M, buildingLimits, checkSection, clearOfRoad, keepBuildings, rawState, roadEdges, sectionStations, shareInWater, simplifyRing, stationsModuleIsCurrent } from '../scripts/section-companions.mjs';
import { companionFile, readCompanions, roadsideConfig, sectionIds, sectionPaths, vegetationSpec } from '../scripts/section-inputs.mjs';
import { validateVegetation } from '../scripts/vegetation-stretches.mjs';
import { roadsideFor } from '../src/app/world-streaming-pilot';
import { QUALITY } from '../src/render/quality';
import { vegetationForRoute } from '../src/render/roadside-trees';
import { createVehicleState, getVehicleDefinition, stepVehicle, VEHICLE_FIXED_DT as dt } from '../src/vehicles';
import { crossSection, oppositeCarriageway } from '../src/world/carriageway';
import { ROUTE_SCENERY, sceneryFor } from '../src/world/canyon-scenery';
import { stationsForRoute } from '../src/world/fuel-stations';
import { groundCoverGroups, groundMaterialAt, patchMaterialAt } from '../src/world/ground-cover';
import type { OsmRoadsideData } from '../src/world/osm-roadside';
import { osmRoadsideFor } from '../src/world/osm-roadside-routes';
import { planRoadsideTrees, waterSpanAt } from '../src/world/roadside-vegetation';
import { WorldRoute, type RoutePackage } from '../src/world/route';
import { registerJoinedRoute } from '../src/world/route-sections';
import { FIELD_GRID_M, type GroundPatches } from '../src/world/scenery-spec';
import { forgetSection, registerSection, type SectionCompanions } from '../src/world/section-registry';
import { TerrainGrid } from '../src/world/terrain';
import { nullScene, nullWorld } from './support/null-scene';

const IDS = sectionIds();
const companions = new Map<string, SectionCompanions>(), routes = new Map<string, RoutePackage>();
const companionsOf = (id: string) => { let c = companions.get(id); if (!c) companions.set(id, c = readCompanions(sectionPaths(id)) as SectionCompanions); return c; };
const routeOf = (id: string) => { let r = routes.get(id); if (!r) routes.set(id, r = JSON.parse(readFileSync(sectionPaths(id).routeFile, 'utf8')) as RoutePackage); return r; };

describe('companion files', () => {
  it('covers the forty sections beyond Banff, each with one current file named by its content', () => {
    expect(IDS).toHaveLength(40);
    expect(IDS[0]).toBe('banff-kananaskis'); expect(IDS.at(-1)).toBe('aulac-borden-carleton');
    const errors = IDS.flatMap(id => checkSection(id).errors);
    expect(errors).toEqual([]);
    for (const id of IDS) {
      const c = companionsOf(id);
      expect(c.schema).toBe('tcr-section-companions/1'); expect(c.routeId).toBe(`hwy1-${id}-dev-v1`);
      expect(c.vegetation.routeId).toBe(c.routeId); expect(c.scenery!.routeId).toBe(c.routeId); expect(c.roadside.routeId).toBe(c.routeId);
      // Small enough to load with the package without a pause.
      expect(readFileSync(join(sectionPaths(id).world, companionFile(sectionPaths(id).world)!)).length).toBeLessThan(64 * 1024);
    }
  }, 180_000);

  it('describes every metre of each section, and says that it is modelled', () => {
    for (const id of IDS) {
      const c = companionsOf(id), length = routeOf(id).points.at(-1)!.chainage;
      for (const list of [c.vegetation.stretches, c.scenery!.stretches]) {
        expect(list[0]!.fromM).toBe(0); expect(list.at(-1)!.toM).toBeGreaterThanOrEqual(length - 1);
        for (let i = 1; i < list.length; i++) expect(list[i]!.fromM).toBe(list[i - 1]!.toM);
        for (const s of list) expect(s.evidence).toMatch(/modelled/i);
      }
      expect(c.scenery!.status).toBe('modelled');
      expect(c.scenery!.rivers).toEqual([]);
    }
  });

  it('refuses a stretch list with a hole in it', () => {
    const spec = structuredClone(vegetationSpec('brooks-saskatchewan')) as { stretches: { fromM: number }[] };
    spec.stretches[2]!.fromM += 500;
    expect(validateVegetation(spec, routeOf('brooks-saskatchewan') as never).join('\n')).toMatch(/stretches\[2\]\.fromM/);
  });
});

// ---- Planting ---------------------------------------------------------------------------
const CONIFERS = ['western-red-cedar', 'douglas-fir', 'veteran-red-cedar', 'western-hemlock', 'ponderosa-pine', 'engelmann-spruce', 'subalpine-fir', 'lodgepole-pine'];
/** Trees per kilometre and side, and the shares of species, over part of a section. Sagebrush is a shrub, not a tree. */
function planted(id: string, fromM: number, toM: number) {
  const all = planRoadsideTrees(companionsOf(id).vegetation, fromM, toM), trees = all.filter(t => t.species !== 'big-sagebrush');
  return { perKm: trees.length / ((toM - fromM) / 500), share: (...keys: string[]) => trees.filter(t => keys.includes(t.species)).length / Math.max(1, trees.length) };
}
describe('planting by region', () => {
  // [country, section, from km, to km, trees per km and side: least, most, share of conifers: least, most]
  const REGIONS: readonly [string, string, number, number, number, number, number, number][] = [
    ['Bow Valley montane forest', 'banff-kananaskis', 0, 12, 65, 95, .85, 1],
    ['foothills parkland', 'kananaskis-strathmore', 0, 14, 70, 130, .25, .65],
    ['dry mixed grassland, almost treeless', 'brooks-saskatchewan', 20, 80, .1, 6, 0, .3],
    ['Regina plain, almost treeless', 'moose-jaw-indian-head', 8, 58, 1, 12, 0, .6],
    ['aspen parkland', 'manitoba-brandon', 0, 36, 80, 130, 0, .15],
    ['Red River farmland', 'portage-ste-anne', 18, 54, 4, 20, 0, .4],
    ['Sandilands pine', 'ste-anne-ontario', 16, 39, 410, 510, .7, .95],
    ['Shield forest east of Kenora', 'kenora-dryden', 2, 38, 450, 550, .4, .75],
    ['Shield spruce and pine', 'ignace-upsala', 67, 108, 450, 560, .8, .95],
    ['Superior hills', 'thunder-bay-nipigon', 12, 63, 450, 560, .4, .7],
    ['Clay Belt spruce', 'hearst-kapuskasing', 33, 65, 450, 560, .7, .9],
    ['Clay Belt farms', 'kapuskasing-cochrane', 6, 43, 40, 85, .2, .5],
    ['Temagami pine', 'temagami-north-bay', 0, 45, 360, 460, .5, .8],
    ['Ottawa valley mixed woods', 'north-bay-deep-river', 60, 110, 310, 410, .4, .75],
    ['St. Lawrence plain', 'quebec-montreal', 0, 13, 8, 30, 0, .4],
    ['Temiscouata', 'la-pocatiere-new-brunswick', 95, 150, 320, 430, .4, .8],
    ['Acadian forest', 'fredericton-petitcodiac', 75, 130, 370, 480, .45, .75],
  ];
  it.each(REGIONS)('%s (%s)', (_name, id, from, to, least, most, conifersLeast, conifersMost) => {
    const p = planted(id, from * 1000, to * 1000);
    expect(p.perKm).toBeGreaterThan(least); expect(p.perKm).toBeLessThan(most);
    expect(p.share(...CONIFERS)).toBeGreaterThanOrEqual(conifersLeast); expect(p.share(...CONIFERS)).toBeLessThanOrEqual(conifersMost);
  });

  // Trees of both sides over 2 km, as the game plants them (land use included).
  const forest = (id: string) => { const c = companionsOf(id), spec = { ...c.vegetation, overrides: c.roadside.overrides }, out: number[] = []; for (let m = 0; m + 2000 <= c.vegetation.stretches.at(-1)!.toM; m += 2000) out.push(planRoadsideTrees(spec, m, m + 2000).length / 2); return out.sort((a, b) => a - b); };
  it('reads as forest across the Shield, the Clay Belt and Temagami, within what the game can draw', () => {
    // At High the 1,000 nearest trees are drawn: 1,000 per kilometre fill 500 m of road each way.
    for (const id of ['kenora-dryden', 'dryden-ignace', 'ignace-upsala', 'upsala-thunder-bay', 'thunder-bay-nipigon', 'nipigon-geraldton', 'geraldton-hearst-west', 'pagwa-hearst', 'cochrane-kirkland-lake']) expect(forest(id)[Math.floor(forest(id).length / 2)]!, id).toBeGreaterThan(850);
    for (const id of ['temagami-north-bay', 'north-bay-deep-river', 'la-pocatiere-new-brunswick', 'perth-andover-fredericton', 'fredericton-petitcodiac']) expect(forest(id)[Math.floor(forest(id).length / 2)]!, id).toBeGreaterThan(600);
    // 1,390 per kilometre keep the tree colliders within the range measured in docs/ROADSIDE-VEGETATION.md.
    for (const id of IDS) expect(forest(id).at(-1)!, id).toBeLessThan(1250);
    for (const id of ['strathmore-brooks', 'brooks-saskatchewan', 'saskatchewan-swift-current', 'swift-current-moose-jaw', 'moose-jaw-indian-head', 'portage-ste-anne']) expect(forest(id)[Math.floor(forest(id).length / 2)]!, id).toBeLessThan(60);
  }, 60_000);

  it('does not take a military training area for a parking lot', () => {
    // Petawawa and Gagetown are forest; as built-up land they stood as 25 km of paved lots each.
    for (const id of IDS) expect((roadsideConfig(id) as { classes: Record<string, { landuse?: string[] }> }).classes.built!.landuse, id).not.toContain('military');
    for (const id of ['deep-river-arnprior', 'fredericton-petitcodiac']) expect(companionsOf(id).roadside.overrides.filter(o => o.osmClass === 'built').reduce((s, o) => s + o.toM - o.fromM, 0), id).toBeLessThan(12_000);
  });

  it('puts the trees each region is known by into it', () => {
    expect(planted('banff-kananaskis', 0, 12000).share('lodgepole-pine')).toBeGreaterThan(.35);
    expect(planted('manitoba-brandon', 0, 36000).share('trembling-aspen')).toBeGreaterThan(.6);
    expect(planted('ste-anne-ontario', 16000, 39000).share('lodgepole-pine')).toBeGreaterThan(.6); // stands for jack pine
    expect(planted('hearst-kapuskasing', 33000, 65000).share('engelmann-spruce')).toBeGreaterThan(.55); // black and white spruce
    expect(planted('temagami-north-bay', 0, 45000).share('ponderosa-pine')).toBeGreaterThan(.25); // white and red pine
    expect(planted('casselman-quebec', 0, 26000).share('bigleaf-maple')).toBeGreaterThan(.3); // sugar and silver maple
    // Cottonwoods and poplars stand in the South Saskatchewan valley, not on the range above it.
    expect(planted('brooks-saskatchewan', 93500, 98000).perKm).toBeGreaterThan(8 * planted('brooks-saskatchewan', 20000, 80000).perKm);
    // No coast or dry-interior trees where they do not grow.
    for (const id of IDS.slice(4)) for (const p of Object.values(companionsOf(id).vegetation.profiles)) for (const layer of p.layers)
      for (const key of Object.keys(layer.species)) expect(['veteran-red-cedar', 'douglas-fir']).not.toContain(key);
  });

  it('continues the planting of the road to Banff across the join', () => {
    const golden = JSON.parse(readFileSync('tools/vegetation/hwy1-golden-banff.json', 'utf8')) as { profiles: Record<string, { layers: unknown }>; stretches: { left: string }[] };
    const last = golden.stretches.at(-1)!.left, first = companionsOf('banff-kananaskis').vegetation;
    expect(first.stretches[0]!.left).toBe(last);
    expect(first.profiles[last]!.layers).toEqual(golden.profiles[last]!.layers);
  });

  it('leaves the Tantramar marshes open and stands no tree in water under a bridge', () => {
    let marshM = 0, spans = 0;
    for (const id of ['petitcodiac-aulac', 'aulac-borden-carleton']) for (const s of companionsOf(id).vegetation.stretches) for (const side of [-1, 1] as const) {
      if ((side < 0 ? s.left : s.right) !== 'tantramar-marsh') continue;
      marshM += s.toM - s.fromM;
      expect(planRoadsideTrees(companionsOf(id).vegetation, s.fromM + 100, s.toM - 100).filter(t => t.side === side)).toHaveLength(0);
    }
    expect(marshM).toBeGreaterThan(8000);
    for (const id of IDS) for (const span of companionsOf(id).vegetation.waterSpans) for (const side of [-1, 1]) {
      spans++; expect(waterSpanAt(companionsOf(id).vegetation, (span.fromM + span.toM) / 2, side * span.halfWidthM * .9)).toBeDefined();
    }
    expect(spans).toBeGreaterThan(20);
    // Confederation Bridge: the last 13 km of the race run over the Northumberland Strait.
    const strait = companionsOf('aulac-borden-carleton').vegetation.stretches.filter(s => s.left === 'open-water');
    expect(strait.reduce((sum, s) => sum + s.toM - s.fromM, 0)).toBeGreaterThan(10_000);
  });
});

// ---- Ground -----------------------------------------------------------------------------
describe('ground', () => {
  it('gives one name to one material everywhere, the older sections included', () => {
    const known = new Map<string, string>();
    for (const spec of [...Object.values(ROUTE_SCENERY), ...IDS.map(id => companionsOf(id).scenery!)]) for (const [key, m] of Object.entries(spec.materials)) {
      const text = JSON.stringify([m.texture, m.repeatM, m.tint]);
      expect(known.get(key) ?? text, key).toBe(text);
      known.set(key, text);
    }
    // All made from the scanned textures the game already ships; the count bounds the race's materials.
    expect(known.size).toBeLessThanOrEqual(34);
  });

  it('lays fields along the lines of the ground mesh', () => {
    for (const id of IDS) for (const [key, zone] of Object.entries(companionsOf(id).scenery!.zones)) {
      if (zone.patches?.kind === 'fields') for (const size of zone.patches.sizeM) expect(size % FIELD_GRID_M, `${id} ${key}`).toBe(0);
      if (zone.patches) for (const material of Object.keys(zone.patches.materials)) expect(companionsOf(id).scenery!.materials[material]).toBeDefined();
    }
  });

  it('shares a patchwork out as the zone says, in patches rather than single faces', () => {
    for (const patches of [
      { kind: 'fields', sizeM: [768, 768], beyondM: 34, materials: { grain: 6, grass: 2 } },
      { kind: 'wild', sizeM: [200, 200], beyondM: 16, materials: { grain: 6, grass: 2 } },
    ] satisfies GroundPatches[]) {
      let grain = 0, same = 0; const n = 6000;
      for (let i = 0; i < n; i++) {
        const x = (i * 7919) % 90_000 - 45_000, z = (i * 104_729) % 90_000 - 45_000, here = patchMaterialAt(patches, x, z);
        if (here === 'grain') grain++;
        if (patchMaterialAt(patches, x + 12, z) === here) same++;
      }
      expect(grain / n).toBeGreaterThan(.68); expect(grain / n).toBeLessThan(.82);
      expect(same / n).toBeGreaterThan(.95);
    }
  });

  it('lays a forest floor and a rough verge where forest stands beside the road, a field where it does not', () => {
    const c = companionsOf('hearst-kapuskasing'), scenery = c.scenery!, up = { x: 0, y: 1, z: 0 };
    const planting = { ...c.vegetation, overrides: c.roadside.overrides };
    // Mapped forest right of the road at km 41.6, and the first kilometre of the farms west of it with nothing else mapped.
    const forestM = 41_600, farmM = Array.from({ length: 30 }, (_, i) => 1000 + i * 1000).find(m => !c.roadside.overrides.some(o => o.side === 1 && o.toM > m - 500 && o.fromM < m + 500))!;
    expect(c.roadside.overrides.some(o => o.side === 1 && o.osmClass === 'forest' && o.fromM < forestM - 500 && o.toM > forestM + 500)).toBe(true); expect(farmM).toBeDefined();
    /** Shares of the materials beside a kilometre of road, `from` to `to` metres beyond its edge. */
    const beside = (chainage: number, side: -1 | 1, from: number, to: number, spec: typeof planting | undefined) => {
      const n: Record<string, number> = {}; let all = 0;
      for (let m = -400; m <= 400; m += 20) for (let d = from; d <= to; d += 7) { const key = groundMaterialAt(scenery, { chainage: chainage + m, lateralM: side * (d + 4), aboveRoadM: 0, halfWidthM: 4, x: m, z: side * d, beyondRoadM: d }, up, spec); n[key] = (n[key] ?? 0) + 1; all++; }
      return (...keys: string[]) => keys.reduce((s, k) => s + (n[k] ?? 0), 0) / all;
    };
    const floor = beside(forestM, 1, 20, 110, planting);
    expect(floor('boreal-litter', 'mountain-forest', 'muskeg')).toBeGreaterThan(.95); expect(floor('boreal-litter')).toBeGreaterThan(.2);
    expect(beside(forestM, 1, 1, 12, planting)('forest-verge')).toBeGreaterThan(.95);
    expect(beside(farmM, 1, 20, 110, planting)('boreal-litter', 'forest-verge')).toBeLessThan(.05);
    // Without the planting (and on the sections to Banff, which name none) the stretch alone decides.
    expect(beside(forestM, 1, 1, 12, undefined)('forest-verge')).toBe(0);
    for (const spec of Object.values(ROUTE_SCENERY)) { expect(spec.underPlanting).toBeUndefined(); for (const zone of Object.values(spec.zones)) expect(zone.verge).toBeUndefined(); }
  });

  it('shows granite in the road cuts of the Shield, which the game grades at 1:2', () => {
    const slope = Math.atan(.5), normal = { x: Math.sin(slope), y: Math.cos(slope), z: 0 };
    const cut = (id: string) => groundMaterialAt(companionsOf(id).scenery!, { chainage: 30_000, lateralM: 22, aboveRoadM: 6, halfWidthM: 4, x: 0, z: 0, beyondRoadM: 18 }, normal);
    for (const id of ['kenora-dryden', 'dryden-ignace', 'thunder-bay-nipigon', 'nipigon-geraldton', 'temagami-north-bay']) expect(cut(id), id).toBe('shield-granite');
    expect(cut('swift-current-moose-jaw')).not.toBe('shield-granite');
  });

  it('changes from one zone to the next in patches, keeps fields off the roadside, and cuts Shield rock', () => {
    const id = 'aulac-borden-carleton', scenery = companionsOf(id).scenery!, route = new WorldRoute(routeOf(id));
    // Around the boundary where single triangles of field and forest once stood side by side.
    const boundary = scenery.stretches.find((s, i) => i > 0 && s.fromM > 45_000 && s.fromM < 52_000)!.fromM, s = route.sample(boundary);
    const step = 16, n = 40, positions: number[] = [], indices: number[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) positions.push((i - n / 2) * step, 0, (j - n / 2) * step);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    const groups = groundCoverGroups(scenery, route, positions, indices, { x: s.x, y: s.y, z: s.z }, [boundary - 500, boundary + 500]);
    const of = new Map<string, string>();
    for (const [key, list] of Object.entries(groups)) for (let t = 0; t < list.length; t += 3) of.set(`${list[t]},${list[t + 1]},${list[t + 2]}`, key);
    expect(of.size).toBe(indices.length / 3);
    // The two triangles of a square nearly always carry the same ground.
    let pairs = 0, alike = 0;
    for (let t = 0; t < indices.length; t += 6) { pairs++; if (of.get(indices.slice(t, t + 3).join(',')) === of.get(indices.slice(t + 3, t + 6).join(','))) alike++; }
    expect(alike / pairs).toBeGreaterThan(.9);
    expect(sceneryFor('hwy1-hope-cache-creek-dev-v1')!.zones['coastal-canyon']!.patches).toBeUndefined();
    const shield = companionsOf('kenora-dryden').scenery!;
    expect(shield.zones.shield!.rock).toBe('shield-granite');
  });
});

// ---- Buildings --------------------------------------------------------------------------
describe('buildings beside a divided road', () => {
  const id = 'kananaskis-strathmore', route = routeOf(id), edges = roadEdges(route), line = new RouteLine(route), projector = new RouteProjector(line), cfg = roadsideConfig(id).buildings as { clearOfVergeM: number; maxPerTile: number; maxCornersPerTile: number; simplifyM: number };
  /** A square building of the given half side, `lateral` metres right of the centreline. */
  const box = (name: string, chainage: number, lateral: number, half = 6, extra: object = {}) => {
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => { const p = line.offset(chainage + a! * half, lateral + b! * half); return [p.lon, p.lat]; });
    return { id: name, chainage, lateral, heightM: 6, use: 'house', ring, ...extra };
  };
  const divided = 40_000, tile = [{ startChainage: 0, endChainage: line.length }];

  it('knows the whole width of the road, median and mirrored carriageway included', () => {
    let checked = 0;
    for (const section of IDS) {
      const data = routeOf(section) as RoutePackage & { corridor?: { medianGaps: [number, number][] }; dividedSpans?: [number, number][] }, e = roadEdges(data), l = e.line;
      for (let c = 100; c < l.length; c += 2500) {
        const width = l.at(c).width, own = crossSection(width);
        expect(e.edgeM(1, c)).toBeGreaterThanOrEqual(own.vergeRightM - 1e-6); expect(e.edgeM(1, c)).toBeLessThan(own.vergeRightM + 1.5);
        if (!(data.dividedSpans ?? []).some(([a, b]) => c >= a && c <= b)) continue;
        const drawn = -oppositeCarriageway(width, e.gapAt(c)).vergeOuterM;
        expect(e.edgeM(-1, c), `${section} km ${c / 1000}`).toBeGreaterThanOrEqual(drawn - 1e-6); expect(e.edgeM(-1, c)).toBeLessThan(drawn + 3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('drops a building on either carriageway or in the median and keeps one beyond the verge', () => {
    expect(edges.divided(divided)).toBe(true);
    const left = edges.edgeM(-1, divided), right = edges.edgeM(1, divided), width = line.at(divided).width, gap = edges.gapAt(divided), counts: Record<string, number> = {};
    const kept = keepBuildings([
      box('on-own-carriageway', divided, 0), box('in-the-median', divided, -(width / 2 + gap / 2), 1), box('on-the-mirrored-carriageway', divided, -(width + gap + 2)),
      box('at-the-verge', divided, right + 7), box('large-with-one-corner-on-the-road', divided + 300, right + 45, 44),
      box('clear-right', divided, right + cfg.clearOfVergeM + 8), box('clear-left', divided, -(left + cfg.clearOfVergeM + 8)),
      box('past-the-end', line.length, 80),
    ], projector, edges, cfg, tile, counts);
    expect(kept.map(b => b.id).sort()).toEqual(['clear-left', 'clear-right']);
    expect(counts).toEqual({ onRoad: 5, beyondSection: 1 });
  });

  it('drops a building that stands in mapped water and keeps one on the shore', () => {
    const lateral = edges.edgeM(1, divided) + 60, shore = lateral + 10, counts: Record<string, number> = {};
    const landAt = (lon: number, lat: number) => projector.project(lon, lat)!.lateral > shore ? 'water' : null;
    const boathouse = box('boathouse', divided, lateral + 14), cottage = box('cottage', divided, lateral);
    expect(shareInWater(cottage.ring, landAt)).toBe(0); expect(shareInWater(boathouse.ring, landAt)).toBeGreaterThan(.6);
    expect(keepBuildings([boathouse, cottage], projector, edges, cfg, tile, counts, landAt).map(b => b.id)).toEqual(['cottage']);
    expect(counts).toEqual({ inWater: 1 });
  });

  it('keeps a full tile within its limits: nearest and largest first, houses before garages', () => {
    const start = 30_000, tiles = [{ startChainage: start, endChainage: start + 1500 }, { startChainage: start + 1500, endChainage: start + 3000 }], counts: Record<string, number> = {};
    const list = Array.from({ length: 900 }, (_, i) => box(`b${i}`, start + 20 + (i % 180) * 8, 60 + Math.floor(i / 180) * 30, 3, i % 5 === 4 ? { use: 'garage' } : {}));
    const other = box('other-tile', start + 2000, 230, 4), kept = keepBuildings([...list, other], projector, edges, cfg, tiles, counts);
    expect(kept.filter(b => b.chainage < start + 1500)).toHaveLength(cfg.maxPerTile);
    expect(kept.at(-1)!.id).toBe('other-tile');
    expect(counts.tileFull).toBe(900 - cfg.maxPerTile);
    const mean = (l: { lateral: number }[]) => l.reduce((s, b) => s + b.lateral, 0) / l.length;
    expect(mean(kept.slice(0, -1))).toBeLessThan(mean(list) - 25);
    expect(kept.filter(b => b.use === 'garage').length).toBeLessThan(cfg.maxPerTile * .15);
    for (let i = 1; i < kept.length; i++) expect(kept[i]!.chainage).toBeGreaterThanOrEqual(kept[i - 1]!.chainage);
  });

  it('straightens walls by no more than the tolerance and never below four corners', () => {
    const at = line.offset(divided, 100), k = metresPerDegree(at.lat), ring = [[0, 0], [10, .1], [20, 0], [20, 12], [0, 12]].flatMap(([x, y]) => [at.lon + x! / k.lon, at.lat + y! / k.lat]);
    expect(simplifyRing(ring, .35)).toHaveLength(8);
    expect(simplifyRing(ring, .05)).toHaveLength(10);
    expect(simplifyRing(ring.slice(0, 8), 50)).toHaveLength(8);
  });

  const COMPILED = IDS.filter(section => companionsOf(section).roadside.available);
  it('has land use, water and buildings from OpenStreetMap for all forty sections', () => {
    expect(COMPILED).toEqual(IDS);
    for (const section of IDS) { const r = companionsOf(section).roadside; expect(r.osm, section).toBe(true); expect(r.counts.buildings, section).toBeGreaterThan(10); expect(r.counts.overrides, section).toBeGreaterThan(10); expect(r.counts.waterRows, section).toBeGreaterThan(0); }
  });
  it.each(COMPILED)('keeps the mapped buildings of %s off the road and within the limits of a tile', section => {
    const paths = sectionPaths(section), c = companionsOf(section), limits = buildingLimits(section);
    const text = readFileSync(join(paths.world, c.roadside.asset!.url.slice('/world/'.length)), 'utf8'), data = JSON.parse(text) as OsmRoadsideData;
    expect(text.length).toBeLessThan(1.6 * 1024 ** 2);
    expect(data.attribution).toMatch(/OpenStreetMap contributors/);
    const l = new RouteLine(routeOf(section)), p = new RouteProjector(l), e = roadEdges(routeOf(section)), every = Math.max(1, Math.floor(data.buildings.length / 250));
    data.buildings.forEach(([name, , , ring], i) => { if (i % every === 0) expect(clearOfRoad([...ring], p, e), `${section} ${name}`).toBeGreaterThan(limits.clearOfVergeM - 1); });
    const { tiles } = JSON.parse(readFileSync(paths.manifestFile, 'utf8')) as { tiles: { startChainage: number; endChainage: number }[] };
    for (const t of tiles) {
      const mine = data.buildings.filter(b => b[1] >= t.startChainage && b[1] < t.endChainage);
      expect(mine.length).toBeLessThanOrEqual(limits.maxPerTile + 1); expect(mine.reduce((s, b) => s + b[3].length / 2, 0)).toBeLessThanOrEqual(limits.maxCornersPerTile + 40);
    }
  }, 60_000);

  it('says what is missing of an unfinished download', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tcr-raw-')), chunk = (n: number, fromM: number, toM: number) => writeFileSync(join(dir, `chunk-00${n}.json.gz`), gzipSync(JSON.stringify({ schema: 'tcr-osm-raw/1', routeId: 'test', fromM, toM, elements: [] })));
    try {
      const paths = { rawDir: dir, routeId: 'test' };
      expect(rawState(paths, 30_000).missing).toMatch(/0 chunks saved/);
      chunk(0, 0, 10_000); chunk(2, 20_000, 30_000);
      expect(rawState(paths, 30_000).missing).toMatch(/mapped to km 10\.0 of 30\.0/);
      chunk(1, 10_000, 20_000);
      expect(rawState(paths, 30_000).missing).toBe('');
      writeFileSync(join(dir, 'chunk-001.json.gz'), 'half a file');
      expect(rawState(paths, 30_000).missing).toMatch(/chunk-001\.json\.gz cannot be read/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

// ---- Fuel stops -------------------------------------------------------------------------
describe('fuel and charging stops beyond Banff', () => {
  /** Kilometres a car runs on a full tank or battery at a steady speed. */
  function rangeKm(carId: string, kmh: number): number {
    const def = getVehicleDefinition(carId), s = createVehicleState(carId, { x: 0, y: 0, z: 0 }), electric = def.propulsion === 'electric';
    s.speedMps = kmh / 3.6;
    for (let i = 0; i < 40 / dt; i++) stepVehicle(s, { throttle: Math.max(0, Math.min(1, (kmh / 3.6 - s.speedMps) * .5 + .3)), brake: 0, steer: 0 }, {}, dt);
    return (electric ? def.batteryCapacityKwh / (def.batteryCapacityKwh - s.batteryKwh) : def.fuelCapacityL / (def.fuelCapacityL - s.fuelL)) * s.distanceM / 1000;
  }
  /** Every stop beyond Banff, in metres from the end of the older sections. */
  const stops = () => { let from = 0; const at: { m: number; electric: boolean; id: string }[] = []; for (const id of IDS) { for (const s of sectionStations(id).stations) at.push({ m: from + s.chainageM, electric: s.services.includes('electric'), id: s.id }); from += routeOf(id).points.at(-1)!.chainage; } return { at, end: from }; };

  it('keeps the one module current and follows the rules of every section', () => {
    expect(stationsModuleIsCurrent()).toBe(true);
    for (const id of IDS) {
      const { errors, stations, spec } = sectionStations(id), length = routeOf(id).points.at(-1)!.chainage;
      expect(errors).toEqual([]);
      const played = stationsForRoute(`hwy1-${id}-dev-v1`);
      expect(played.map(s => [s.id, s.chainageM, s.place, s.services, s.exit])).toEqual(stations.map(s => [s.id, s.chainageM, s.place, s.services, s.exit]));
      const edgesM = [0, ...played.map(s => s.chainageM), length];
      for (let i = 1; i < edgesM.length; i++) expect(edgesM[i]! - edgesM[i - 1]!).toBeLessThanOrEqual(spec.maxGapM);
      for (const s of played) {
        expect(s.status).toBe('modelled');
        expect(s.chainageM).toBeGreaterThanOrEqual(STATION_JOIN_M); expect(s.chainageM).toBeLessThanOrEqual(length - STATION_JOIN_M);
        expect(routeOf(id).points.some(p => (p.structure === 'bridge' || p.structure === 'tunnel') && p.chainage > s.chainageM - 200 && p.chainage < s.chainageM + 60), `${id} ${s.id}`).toBe(false);
      }
    }
  });

  it('is never farther apart, joins included, than every car runs flat out', () => {
    const { at, end } = stops();
    expect(at.every(s => s.electric)).toBe(true);
    const gaps = at.map((s, i) => s.m - (at[i - 1]?.m ?? 0)), widest = Math.max(...gaps, end - at.at(-1)!.m) / 1000;
    expect(Math.min(...gaps.slice(1))).toBeGreaterThan(2000);
    for (const car of ['aurora-e', 'vesper-e', 'atlas-v16', 'northstar-rs', 'boreal-absolut', 'kestrel-918']) expect(rangeKm(car, 350), car).toBeGreaterThan(widest);
  });

  it('is the only thing of these sections in the game\'s own code', () => {
    const generated = readdirSync('src/world/generated'), files = (readdirSync('src', { recursive: true }) as string[]).filter(f => f.endsWith('.ts'));
    expect(generated.filter(f => IDS.some(id => f.includes(id)))).toEqual([]);
    for (const f of files) for (const line of readFileSync(join('src', f), 'utf8').split('\n')) if (/^\s*import\b|\bimport\(/.test(line)) expect(IDS.find(id => line.includes(`hwy1-${id}`)), f).toBeUndefined();
    expect(readFileSync('src/world/generated/hwy1-east-stations.ts').length).toBeLessThan(12 * 1024);
  });
});

// ---- Registered while the game runs -----------------------------------------------------
describe('a section registered after the start', () => {
  const id = 'ontario-kenora', routeId = `hwy1-${id}-dev-v1`, JOINED = 'race-of-one-section';
  afterEach(() => forgetSection(routeId));

  it('is found by every lookup from then on, and forgotten with its package', async () => {
    const route = new WorldRoute(routeOf(id)), c = companionsOf(id);
    const fetcher: typeof fetch = async input => new Response(Uint8Array.from(readFileSync(join(sectionPaths(id).world, String(input).slice('/world/'.length)))));
    const found = async () => [sceneryFor(routeId), vegetationForRoute(route), osmRoadsideFor(routeId), await roadsideFor(route, fetcher)];
    expect(await found()).toEqual([undefined, undefined, undefined, null]);
    registerSection(routeId, { companions: c });
    const [scenery, planting, index, roadside] = await found();
    expect(scenery).toBe(c.scenery); expect(index).toBe(c.roadside);
    const spec = planting as SectionCompanions['vegetation'];
    expect(spec.stretches).toEqual(c.vegetation.stretches); expect(spec.overrides ?? []).toHaveLength(c.roadside.overrides.length);
    if (c.roadside.available) expect((roadside as { data: OsmRoadsideData }).data.buildings).toHaveLength(c.roadside.counts.buildings);
    forgetSection(routeId);
    expect(await found()).toEqual([undefined, undefined, undefined, null]);
  });

  it('is drawn with ground materials made when its first tile arrives', () => {
    const own = new WorldRoute(routeOf(id)), span = { startM: 0, endM: own.length, offsetM: 0 };
    registerJoinedRoute(JOINED, [{ routeId, ...span }]);
    const race = new WorldRoute({ ...routeOf(id), id: JOINED }, undefined, [{ route: own, ...span }]);
    const world = sectionPaths(id).world, terrain = new TerrainGrid(JSON.parse(readFileSync(join(world, readdirSync(world).find(n => n.startsWith('terrain-'))!), 'utf8')) as ConstructorParameters<typeof TerrainGrid>[0]);
    const { engine, scene, restore } = nullScene();
    try {
      const visual = nullWorld(scene, race, terrain, QUALITY.High, 'streamed'), grounds = () => scene.materials.filter(m => m.name.startsWith('canyon-ground-')).map(m => m.name);
      expect(grounds()).toEqual([]);
      visual.useStreamedSurfaces();
      const s = own.sample(30_000), n = 24, positions: number[] = [], indices: number[] = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) positions.push((i - n / 2) * 40, 0, (j - n / 2) * 40);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
      const interval = [29_500, 30_500] as const, anchor = { x: s.x, y: s.y, z: s.z }, uvs = positions.flatMap((_, i) => i % 3 === 0 ? [positions[i]! / 600, positions[i + 2]! / 600] : []);
      registerSection(routeId, { companions: companionsOf(id) });
      const groundCover = groundCoverGroups(sceneryFor(routeId)!, own, positions, indices, anchor, interval), keys = Object.keys(groundCover);
      expect(keys.length).toBeGreaterThan(1);
      const install = (tile: string) => visual.installStreamedSurface(tile, 'terrain', { positions: new Float32Array(positions), indices: new Uint32Array(indices), interval, groundCover, trees: [] }, uvs, anchor);
      const release = install('first');
      for (const key of keys) expect(scene.meshes.some(m => m.name.startsWith(`streamed-terrain-${key}-first`)), key).toBe(true);
      const made = grounds();
      for (const key of keys) expect(made.some(name => name.startsWith(`canyon-ground-${key}`)), key).toBe(true);
      // The next tile uses the same materials, and the quality setting reaches them.
      install('second')();
      expect(grounds()).toEqual(made);
      visual.setQuality(QUALITY.Low); visual.setQuality(QUALITY.High);
      release(); visual.dispose();
    } finally { restore(); scene.dispose(); engine.dispose(); }
  });
});

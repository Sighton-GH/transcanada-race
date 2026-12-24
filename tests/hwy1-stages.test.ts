import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vegetationIsCurrent } from '../scripts/vegetation-stretches.mjs';
import { FOLIAGE_SPECIES } from '../src/render/coastal-foliage';
import { mixedMarkingLines, runsBy } from '../src/render/road-markings';
import { gradeCorridor, routeUndivided, MEDIAN_FROM_SHARE } from '../src/world/corridor-grading';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { HWY1_LEG_VEGETATION } from '../src/world/hwy1-vegetation';
import { sceneryFor } from '../src/world/canyon-scenery';
import { groundMaterialAt } from '../src/world/ground-cover';
import type { RoadMeshSample } from '../src/world/road-surface';
import { validateRoute, WorldRoute, type RouteCoordinate, type RoutePackage } from '../src/world/route';
// @ts-expect-error The builder is a plain ES module script without type declarations.
import { dividedSpans, followEastbound, loadStages, stageErrors } from '../scripts/hwy1/build-leg.mjs';

interface Stage { id: string; order: number; continues?: string; candidate: { startM: number; endNearM: number }; vegetation: string }
const packaged = (stage: string) => {
  const dir = `assets/geodata/hwy1-${stage}`, world = `${dir}/world`;
  const route = JSON.parse(readFileSync(`${world}/${readdirSync(world).find(f => f.startsWith('route-') && f !== 'route-manifest.json')}`, 'utf8')) as RoutePackage;
  return { route, report: JSON.parse(readFileSync(`${dir}/report.json`, 'utf8')) as { candidateStartM: number; candidateEndM: number; lengthM: number } };
};

describe('G19 Highway 1 stages beyond Hope', () => {
  it('describes every stage in a data file, each continuing the one before', () => {
    const stages = loadStages() as Stage[];
    expect(stages.map(s => s.id)).toEqual(['hope-cache-creek', 'cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff']);
    for (let i = 1; i < stages.length; i++) {
      // A stage starts on the exact candidate knot where the built stage before it ends.
      expect(stages[i]!.continues).toBe(stages[i - 1]!.id);
      expect(stages[i]!.candidate.startM).toBe(packaged(stages[i - 1]!.id).report.candidateEndM);
    }
    for (const s of stages) {
      expect(packaged(s.id).report.candidateStartM).toBe(s.candidate.startM);
      expect(vegetationIsCurrent(s.vegetation)).toEqual({ ok: true, errors: [] });
    }
    expect(stageErrors({ schema: 'x', id: 'a', order: 0 }, 'b.json').length).toBeGreaterThan(3);
  });

  it('packages Cache Creek to Kamloops as two-way road that is divided on the Kamloops freeway', () => {
    const { route: data, report } = packaged('cache-creek-kamloops');
    expect(report.lengthM).toBeGreaterThan(84000);
    expect(report.lengthM).toBeLessThan(84500);
    expect(data.undivided).toBe(true);
    // Divided from the Highway 5 (Coquihalla) junction, exit 362, to the stage end past Valleyview.
    expect(data.dividedSpans).toHaveLength(1);
    const [from, to] = data.dividedSpans![0]!;
    expect(from).toBeGreaterThan(71000);
    expect(from).toBeLessThan(73000);
    expect(to).toBeCloseTo(report.lengthM, 3);
    const route = new WorldRoute(data);
    expect(route.undividedAt(30000)).toBe(true);
    expect(route.hasOppositeCarriageway(30000)).toBe(false);
    expect(route.undividedAt(78000)).toBe(false);
    expect(route.hasOppositeCarriageway(78000)).toBe(true);
    const undivided = routeUndivided(route);
    expect(typeof undivided).toBe('function');
    expect((undivided as (c: number) => boolean)(30000)).toBe(true);
    // The earlier stage has no divided sections: the whole road is two-way.
    expect(routeUndivided(new WorldRoute(packaged('hope-cache-creek').route))).toBe(true);
    expect(HWY1_LEG_VEGETATION[data.id]).toBeDefined();
  });

  it('grades a median, its barrier and the other carriageway only inside divided spans', () => {
    // Synthetic straight fixture (no Canadian geographic evidence): two-way road divided from 400 to 700 m.
    const origin = { lat: 50.7, lon: -120.5, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
    let chainage = 0;
    for (let z = 0; z <= 1100; z += 12) {
      const geo = frame.toGlobal({ x: 0, y: 0, z });
      if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
      points.push({ ...geo, chainage, width: 7.2, sourceId: 'synthetic-fixture' });
    }
    const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-divided-span-fixture', title: 'Synthetic divided span', fullRouteComplete: false,
      elevationStatus: 'flat test fixture', sourceIds: ['synthetic-fixture'], origin, points, undivided: true, dividedSpans: [[400, 700]] });
    const shoulder: number[] = [], shoulderIndices: number[] = [];
    for (let i = 0, z = 0; z <= 1080; z += 12, i++) {
      const s = route.sample(z), rx = Math.cos(s.heading), rz = -Math.sin(s.heading);
      shoulder.push(s.x - rx * 5.6, 0, s.z - rz * 5.6, s.x + rx * 5.6, 0, s.z + rz * 5.6);
      if (i) shoulderIndices.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    }
    const terrain = { positions: new Float32Array([-400, -1, -200, 400, -1, -200, -400, -1, 1300, 400, -1, 1300]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]), uvs: [0, 0, 1, 0, 0, 1, 1, 1] };
    const graded = gradeCorridor({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [0, 1080], undivided: routeUndivided(route),
      opposite: c => route.hasOppositeCarriageway(c), terrain,
      shoulder: { positions: new Float32Array(shoulder), indices: new Uint32Array(shoulderIndices), uvs: shoulder.filter((_, k) => k % 3 !== 1).map(v => v / 10) } });
    expect(graded.stats.oppositeRows).toBeGreaterThan(20);
    // The two directions part on one pavement (MEDIAN_OPENING_M at either end); the median and its barrier stand on every row past it.
    const open = Array.from({ length: 91 }, (_, i) => i * 12).filter(z => route.hasOppositeCarriageway(z) && route.dividedShare(z) >= MEDIAN_FROM_SHARE);
    expect(open.length).toBeGreaterThan(10);
    expect(graded.stats.medianBarrierRows).toBe(open.length);
    const p = graded.barrier.positions;
    expect(p.length).toBeGreaterThan(0);
    for (let k = 2; k < p.length; k += 3) {
      const c = route.project(p[k - 2]!, p[k]!).chainage;
      expect(c).toBeGreaterThanOrEqual(open[0]! - 13);
      expect(c).toBeLessThanOrEqual(open.at(-1)! + 13);
    }
    // Wholly two-way: no median barrier at all.
    const twoWay = gradeCorridor({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [0, 1080], undivided: true, opposite: () => false, terrain,
      shoulder: { positions: new Float32Array(shoulder), indices: new Uint32Array(shoulderIndices), uvs: shoulder.filter((_, k) => k % 3 !== 1).map(v => v / 10) } });
    expect(twoWay.stats.medianBarrierRows).toBe(0);
    expect(twoWay.stats.oppositeRows).toBe(0);
    // High fill on two-way road: guardrail on both outside edges, as before the median work.
    const fill = { ...terrain, positions: terrain.positions.map((v, k) => k % 3 === 1 ? -10 : v) };
    const high = gradeCorridor({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [0, 1080], undivided: true, opposite: () => false, terrain: fill,
      shoulder: { positions: new Float32Array(shoulder), indices: new Uint32Array(shoulderIndices), uvs: shoulder.filter((_, k) => k % 3 !== 1).map(v => v / 10) } });
    expect(high.stats.medianBarrierRows).toBe(0);
    const sides = new Set<number>();
    for (let k = 2; k < high.barrier.positions.length; k += 3) sides.add(Math.sign(route.project(high.barrier.positions[k - 2]!, high.barrier.positions[k]!).lateral));
    expect([...sides].sort()).toEqual([-1, 1]);
  });

  it('rejects divided spans that are unordered, outside the route or on a divided route', () => {
    const { route } = packaged('cache-creek-kamloops');
    const end = route.points.at(-1)!.chainage;
    for (const spans of [[[100, 50]], [[0, end + 10]], [[500, 900], [400, 1000]]] as Array<Array<[number, number]>>) {
      expect(() => validateRoute({ ...route, dividedSpans: spans })).toThrow(/divided spans/);
    }
    expect(() => validateRoute({ ...route, undivided: false })).toThrow(/divided spans/);
  });

  it('merges divided survey sections and moves their stations onto the eastbound carriageway', () => {
    const corridor = { carriageways: [
      { layout: 'two-lane', geo: { from: 0, to: 1000 } }, { layout: 'freeway', geo: { from: 1000, to: 1600 } }, { layout: 'four-lane-divided', geo: { from: 1600, to: 2400 } },
    ] };
    expect(dividedSpans(corridor, (g: { from: number; to: number }) => g)).toEqual([[1000, 2400]]);
    // A straight line due north, 12 m stations; the other carriageway lies 18 m to the right.
    const R = 6371008.8, points = Array.from({ length: 201 }, (_, i) => ({ lon: -120, lat: 50 + i * 12 / R * 180 / Math.PI, chainage: i * 12, sourceM: i * 12, height: 400 }));
    const length = points.at(-1)!.chainage;
    const { spans, shift } = followEastbound(points, [[1200, length]], () => 18, { taperM: 240, length });
    expect(spans[0][0]).toBeCloseTo(1200, 0);
    expect(shift[50]).toBe(0);
    expect(shift[200]).toBeCloseTo(18, 6);
    // Moved east (right of travel) by 18 m at the end, and still 12 m stations.
    expect((points.at(-1)!.lon + 120) * Math.PI / 180 * R * Math.cos(50 * Math.PI / 180)).toBeCloseTo(18, 0);
    for (let i = 1; i < points.length; i++) expect(points[i]!.chainage - points[i - 1]!.chainage).toBeLessThanOrEqual(12 + 1e-9);
    expect(points.at(-1)!.sourceM).toBe(length);
  });

  it('paints two-way lines up to the divided section and divided lines after it', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ chainage: i * 12, x: 0, y: 0, z: i * 12, width: 9, heading: 0, lat: 0, lon: 0, height: 0, sourceId: 't', structure: 'road', grade: 0 }) as RoadMeshSample);
    const runs = runsBy(rows, row => row.chainage < 48);
    expect(runs.map(r => [r.value, r.rows[0]!.chainage, r.rows.at(-1)!.chainage])).toEqual([[true, 0, 36], [false, 36, 96]]);
    const lines = mixedMarkingLines(rows, c => c < 48, c => c >= 48);
    const centre = lines.filter(l => l.kind === 'median');
    // Double yellow on the two-way run; the divided run has its own yellow median-side line plus the mirrored carriageway's.
    expect(centre.filter(l => l.rows.at(-1)!.left[2] <= 36 + 1e-6)).toHaveLength(2);
    expect(centre.filter(l => l.rows[0]!.left[2] >= 36 - 1e-6).length).toBeGreaterThanOrEqual(1);
  });

  it('maps Highway 1 on from Kamloops to Banff in four contiguous sections', () => {
    const ids = ['kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff'];
    let total = 0;
    for (const id of ids) {
      const { route, report } = packaged(id);
      total += report.lengthM;
      expect(HWY1_LEG_VEGETATION[route.id]).toBeDefined();
      expect(sceneryFor(route.id)).toBeDefined();
      expect(() => validateRoute(route)).not.toThrow();
      // Far terrain columns reach the valley walls (up to 5 km beyond the shoulder).
      expect((report as unknown as { farTerrain: { offsetsM: number[] } }).farTerrain.offsetsM.at(-1)).toBe(5000);
    }
    expect(total).toBeGreaterThan(490000);
    expect(total).toBeLessThan(500000);
    // Ends 300 m past the Banff Avenue interchange (candidate 943665 m).
    expect(packaged('golden-banff').report.candidateEndM).toBeGreaterThan(943665);
    expect(packaged('golden-banff').report.candidateEndM).toBeLessThan(944000);
    // Park Bridge (2007) is a bridge although the NRN does not code it.
    const banff = packaged('golden-banff').route;
    const onPark = banff.points.filter(p => p.chainage > 10650 && p.chainage < 10950);
    expect(onPark.length).toBeGreaterThan(10);
    expect(onPark.every(p => p.structure === 'bridge')).toBe(true);
    // Rogers Pass snowsheds come through as tunnel-type structures; the pass is about 1,330 m up.
    const rogers = packaged('revelstoke-golden').route;
    expect(rogers.points.some(p => p.structure === 'tunnel')).toBe(true);
    expect(Math.max(...rogers.points.map(p => p.height))).toBeGreaterThan(1250);
    // Kicking Horse Pass, the highway's high point, is about 1,640 m.
    expect(Math.max(...banff.points.map(p => p.height))).toBeGreaterThan(1550);
    // Divided in Banff National Park, towards the end of the last section.
    expect(new WorldRoute(banff).undividedAt(banff.points.at(-1)!.chainage - 2000)).toBe(false);
  });

  it('covers the high mountain ground with alpine meadow, rock and snow by height', () => {
    const spec = sceneryFor(packaged('golden-banff').route.id)!;
    const up = { x: 0, y: 1, z: 0 }, steep = { x: Math.sin(55 * Math.PI / 180), y: Math.cos(55 * Math.PI / 180), z: 0 };
    const at = (elevationM: number) => ({ chainage: 60000, lateralM: 2000, aboveRoadM: 400, halfWidthM: 5, x: 10.3, z: 20.7, elevationM });
    expect(groundMaterialAt(spec, at(1500), up)).toBe('mountain-forest');
    expect(groundMaterialAt(spec, at(2400), up)).toBe('alpine-meadow');
    expect(groundMaterialAt(spec, at(3100), up)).toBe('snow');
    expect(groundMaterialAt(spec, at(3100), steep)).toBe('limestone');
    // Without a height (older callers), the zone falls back to slope and aspect only.
    expect(groundMaterialAt(spec, { ...at(3100), elevationM: undefined }, up)).toBe('mountain-forest');
  });

  it('has spruce, subalpine fir, lodgepole pine, aspen and birch cards for the mountains', () => {
    for (const key of ['engelmann-spruce', 'subalpine-fir', 'lodgepole-pine', 'trembling-aspen', 'paper-birch']) expect(FOLIAGE_SPECIES.find(s => s.key === key)).toBeDefined();
    expect(FOLIAGE_SPECIES.find(s => s.key === 'trembling-aspen')!.kind).toBe('broadleaf');
  });

  it('has a ponderosa pine card for the dry interior', () => {
    const pine = FOLIAGE_SPECIES.find(s => s.key === 'ponderosa-pine');
    expect(pine).toMatchObject({ kind: 'conifer' });
    expect(pine!.trunkShare).toBeLessThan(1);
  });
});

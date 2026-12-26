/** Lakes, rivers and the sea of the sections beyond Banff: the water files (scripts/section-water.mjs) and what the game makes of them (src/world/section-water.ts). */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalFrame as BuildFrame } from '../scripts/hwy1/geo.mjs';
import { CELL_M, cellCount, compileWater, coverage, outlinesOf, rawChunks, rowsOf, section, shareLevels, waterKind, waterText, type WaterBody, type WaterElement } from '../scripts/section-water.mjs';
import { RACE_LEGS } from '../src/race/legs';
import { LocalFrame } from '../src/world/geodesy';
import { MeshHeights } from '../src/world/natural-ground';
import { oppositeAt } from '../src/world/medians';
import { registerSection, type SectionWaterFile } from '../src/world/section-registry';
import { inSectionWater, levelSurfaceY, readSectionWater, shapeLand, WaterField, waterFieldFor, waterOverGround, WATER_BED_M } from '../src/world/section-water';
import { driveSections, prepareTiles } from './support/drive-tiles';

const LEGS = (JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: Array<{ id: string; world: string; routeId: string }> }).legs, EAST = LEGS.slice(LEGS.findIndex(l => l.id === 'golden-banff') + 1);
const waterOf = (leg: { world: string }) => { const names = readdirSync(leg.world).filter(n => n.startsWith('water-')); return { names, path: join(leg.world, names[0] ?? '') }; };
const key = (i: number, k: number) => (i + 65536) * 131072 + k + 65536;
const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z0, x1, z1, x1, z1, x0, z1, x0, z1, x0, z0];
const sum = (cells: Map<number, Float32Array>) => [...cells.values()].reduce((n, share) => n + share.reduce((a, b) => a + b, 0), 0) * 100;

describe('reading the map', () => {
  it('takes open water and leaves out what is dry, covered or a tank', () => {
    expect(waterKind({ natural: 'water', water: 'lake' })).toMatchObject({ lake: true, flowing: false });
    expect(waterKind({ natural: 'water', name: 'Red River' })).toMatchObject({ flowing: true });
    expect(waterKind({ natural: 'water', name: 'River Lake' })).toMatchObject({ flowing: false, lake: true });
    expect(waterKind({ waterway: 'riverbank' })).toMatchObject({ flowing: true });
    expect(waterKind({ natural: 'bay' })).toMatchObject({ bay: true });
    for (const tags of ([{ natural: 'water', intermittent: 'yes' }, { natural: 'water', covered: 'yes' }, { natural: 'water', water: 'wastewater' }, { natural: 'wetland' }, { waterway: 'stream' }] as Array<Record<string, string>>)) expect(waterKind(tags), JSON.stringify(tags)).toBeNull();
  });
  it('closes a small slip in an outline and refuses one with a part missing', () => {
    const at = (x: number, y: number) => ({ lat: 49 + y / 111_200, lon: -95 + x / 72_954 }), way = (...points: Array<[number, number]>): WaterElement => ({ type: 'way', id: 1, geometry: points.map(p => at(...p)) });
    const joints: number[] = [];
    expect(outlinesOf(way([0, 0], [400, 0], [400, 400], [0, 400], [0, 0]), joints)).toHaveLength(1); expect(joints).toEqual([]);
    expect(outlinesOf(way([0, 0], [400, 0], [400, 400], [0, 80]), joints)).toHaveLength(2); expect(joints[0]).toBeCloseTo(80, 0);
    expect(outlinesOf(way([0, 0], [4000, 0], [4000, 400]))).toBeNull();
    // A relation whose outer ring comes in two pieces, one of them missing from the answer.
    const half = (points: Array<[number, number]>) => ({ type: 'way', role: 'outer', geometry: points.map(p => at(...p)) });
    expect(outlinesOf({ type: 'relation', id: 2, members: [half([[0, 0], [900, 0], [900, 900]]), half([[900, 900], [0, 900], [0, 0]])] })).toHaveLength(2);
    expect(outlinesOf({ type: 'relation', id: 2, members: [half([[0, 0], [900, 0], [900, 900]])] })).toBeNull();
  });
  it('fills outlines by area, with their islands, and wherever they close', () => {
    const cells = new Set<number>(); for (let i = -5; i < 25; i++) for (let k = -5; k < 25; k++) cells.add(key(i, k));
    const rows = rowsOf(cells), lake = coverage([...box(5, 5, 605, 605), ...box(205, 205, 305, 305)], rows);
    expect(sum(lake) / (600 * 600 - 100 * 100)).toBeCloseTo(1, 1);
    expect(lake.has(key(6, 6))).toBe(false); expect(Array.from(lake.get(key(2, 2))!)).toEqual(Array(16).fill(1));
    // An outline that closes hundreds of kilometres away fills all of the cells between its shores.
    const wide = coverage(box(-400_000, 85, 300_000, 165), rows); expect(sum(wide)).toBeCloseTo(30 * 40 * 80, -3);
    expect(() => coverage([0, 0, 0, 400, 0, 400, 400, 400], rows)).toThrow('does not close');
  });
});

/** Flat land at 100 m with a road along z, for compileWater. `heightAt` is the surveyed ground, `road` the road's height and structure. */
function syntheticGround(heightAt: (x: number, z: number) => number, road: (z: number) => { y: number; structure?: string } = () => ({ y: 101 })) {
  const origin = { lon: -95, lat: 49.8, height: 90 }, frame = new BuildFrame(origin), local = new LocalFrame(origin), n = -30, positions: number[] = [], indices: number[] = [], columns = 91, rows = 101;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) { const x = (c - 45) * 20, z = r * 20; let y = 0; for (let pass = 0; pass < 3; pass++) y += heightAt(x, z) + n - local.toGlobal({ x, y, z }).height; positions.push(x, y, z); }
  for (let r = 1; r < rows; r++) for (let c = 1; c < columns; c++) { const d = r * columns + c; indices.push(d - columns - 1, d - 1, d - columns, d - columns, d - 1, d); }
  const stations = Array.from({ length: 201 }, (_, at) => { const z = at * 10, g = local.toGlobal({ x: 0, y: 0, z }); return { c: z, x: 0, z, n, lon: g.lon, lat: g.lat, right: 8, left: 8, tx: 0, tz: 1, structure: 'road', ...road(z) }; });
  const area = (id: number, tags: Record<string, string>, points: Array<[number, number]>): WaterElement => ({ type: 'way', id, tags: { natural: 'water', ...tags }, geometry: [...points, points[0]!].map(([x, z]) => { const g = local.toGlobal({ x, y: 0, z }); return { lat: g.lat, lon: g.lon }; }) });
  return { ground: { route: {}, routeSha256: 'r', frame, coarse: () => undefined, stations, tiles: [{ pilotMeshOrigin: origin, pilotSurfaces: [{ kind: 'terrain', positions, indices }] }], length: 2000, reach: 880 }, area, n };
}
const LEG = { id: 'test', routeId: 'test-water', world: '' }, square = (x0: number, z0: number, x1: number, z1: number): Array<[number, number]> => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

describe('a section\'s water', () => {
  it('stands as high as the survey has the lake, and falls with a river', () => {
    const inLake = (x: number, z: number) => x > 90 && x < 510 && z > 490 && z < 910, inRiver = (x: number) => x < -90 && x > -310;
    const { ground, area, n } = syntheticGround((x, z) => inLake(x, z) ? 97 : inRiver(x) ? 96 - z / 200 : 100);
    const { file, stats } = compileWater(LEG, [area(1, { name: 'Test Lake', water: 'lake' }, square(100, 500, 500, 900)), area(2, { water: 'river' }, square(-300, -5, -100, 1995))], ground);
    expect(stats).toMatchObject({ areas: 2, incomplete: [], dropped: 0, lowered: 0 });
    expect(readSectionWater(JSON.parse(waterText(file)), 'test-water', 'r')).toEqual(file);
    const field = new WaterField(file), lake = field.at(300, 700, 16)!, up = field.at(-200, 300, 16)!, down = field.at(-200, 1700, 16)!;
    expect(lake).toMatchObject({ share: 1, tone: 'clear' }); expect(lake.levelM).toBeCloseTo(97 + n, 1);
    expect(up.levelM).toBeCloseTo(96 - 1.5 + n, 0); expect(up.levelM - down.levelM).toBeGreaterThan(6); expect(up.levelM - down.levelM).toBeLessThan(8);
    // 400 m x 400 m and 200 m x 2 km.
    expect(cellCount(file)).toBeGreaterThan(100 + 240); expect(cellCount(file)).toBeLessThan(121 + 320);
    expect(field.at(0, 700, 16)).toBeNull(); expect(field.shoreIn(100, 700, 40)).toBe(true); expect(field.shoreIn(300, 700, 40)).toBe(false);
  });
  it('keeps off a road that lies lower and stays under a deck', () => {
    const bridge = (z: number) => z >= 1400 && z <= 1600;
    const { ground, area, n } = syntheticGround(() => 100, z => bridge(z) ? { y: 100.6, structure: 'bridge' } : { y: 100.1 });
    const { file, stats } = compileWater(LEG, [area(1, { water: 'pond' }, square(-60, 600, 60, 700)), area(2, { water: 'lake' }, square(-400, 1450, 400, 1550))], ground);
    expect(stats.dropped).toBeGreaterThan(0); expect(stats.lowered).toBeGreaterThan(0);
    const field = new WaterField(file);
    for (let z = 600; z <= 700; z += 5) for (let x = -15; x <= 15; x += 5) expect(field.at(x, z, 4), `${x} ${z}`).toBeNull();
    expect(field.at(50, 650, 8)!.share).toBe(1);
    expect(field.at(0, 1500, 10)!.levelM - n).toBeCloseTo(100.6 - 1.6, 1); expect(field.at(300, 1500, 10)!.levelM - n).toBeCloseTo(100, 1);
  });
  it('gives a lake two sections touch one level, from the one that sees more of it', () => {
    const body = (id: string, level: number, count: number, standing = true): WaterBody => ({ id, levels: new Map([[1, level], [2, level]]), standing, count });
    const mine = [body('a', 10, 5), body('b', 20, 50), body('c', 30, 5, false)];
    expect(shareLevels(mine, [body('a', 11, 40), body('b', 21, 40), body('c', 31, 40, false)])).toBe(1);
    expect(mine.map(b => [...b.levels.values()])).toEqual([[11, 11], [20, 20], [30, 30]]);
  });
});

describe('the water field', () => {
  const file = (cells: number[], runs?: number[]): SectionWaterFile => ({ schema: 'tcr-section-water/1', routeId: 'x', routeSha256: 'r', cellM: CELL_M, licences: [], bodies: [{ tone: 'clear', cells, ...(runs ? { runs } : {}) }] });
  it('reads a row of whole cells as the cells themselves', () => {
    const cells = new WaterField(file([-3, 2, 65535, 1000, -2, 2, 65535, 1000, -1, 2, 65535, 1000, 0, 2, 15, 1000])), runs = new WaterField(file([0, 2, 15, 1000], [-3, 2, 3, 1000]));
    expect(runs.count).toBe(4); expect(runs.count).toBe(cells.count);
    for (let x = -140; x < 60; x += 7) for (let z = 60; z < 140; z += 9) for (const size of [8, 16, 60]) { expect(runs.at(x, z, size)).toEqual(cells.at(x, z, size)); expect(runs.shoreIn(x, z, size)).toBe(cells.shoreIn(x, z, size)); }
    // The lowest row of quarter squares alone.
    expect(runs.at(20, 85, 10)!.share).toBe(1); expect(runs.at(20, 95, 10)).toBeNull();
  });
  it('refuses a damaged file', () => {
    expect(() => readSectionWater(file([0, 0, 65536, 1]), 'x')).toThrow('malformed'); expect(() => readSectionWater(file([0, 0, 1]), 'x')).toThrow('malformed');
    expect(() => readSectionWater(file([], [0, 0, 0, 1]), 'x')).toThrow('malformed'); expect(() => readSectionWater(file([]), 'y')).toThrow('not y'); expect(() => readSectionWater(file([]), 'x', 'other')).toThrow('another route');
  });
  it('shapes the land to it and covers the ground under water, no more', () => {
    const frame = new LocalFrame({ lat: 49, lon: -95, height: 0 }), field = new WaterField(file([0, 0, 65535, 1000]));
    const middle = shapeLand(field, frame, 20, 30, 20, 0)!, high = shapeLand(field, frame, 44, 2, 20, 0)!;
    expect(middle.wet).toBe(true); expect(middle.surfaceY).toBeCloseTo(10, 2); expect(middle.land).toBeCloseTo(10 - WATER_BED_M, 2);
    expect(high.wet).toBe(false); expect(high.land).toBeGreaterThan(high.surfaceY); expect(shapeLand(field, frame, 80, 30, 20, 0)).toBeNull();
    // A deeper bed stays as it is, and so does land above the shore.
    expect(shapeLand(field, frame, 20, 3, 20, 0)!.land).toBe(3); expect(shapeLand(field, frame, 44, 15, 20, 0)!.land).toBe(15);
    expect(inSectionWater(field, frame, 20, 8, 20)).toBe(true); expect(inSectionWater(field, frame, 20, 14, 20)).toBe(false); expect(inSectionWater(field, frame, 90, 8, 20)).toBe(false);
    const meshes = waterOverGround([0, 0, 0, 8, 0, 0, 0, 0, 8, 80, 0, 80, 88, 0, 80, 80, 0, 88], [0, 2, 1, 3, 5, 4], Float64Array.from([5, 5, NaN, NaN, NaN, NaN]), Uint8Array.from([1, 0, 0, 0, 0, 0]), { x: 0, y: 0, z: 0 });
    expect(meshes).toHaveLength(1); expect(Array.from(meshes[0]!.positions)).toEqual([0, 5, 0, 0, 5, 8, 8, 5, 0]);
  });
});

describe('the water files', () => {
  it('has one for every section beyond Banff, made for its route file, compact and with every cell once', { timeout: 120_000 }, () => {
    expect(EAST).toHaveLength(40);
    for (const leg of EAST) {
      const { names, path } = waterOf(leg); expect(names, leg.id).toHaveLength(1);
      const text = readFileSync(path, 'utf8'), manifest = JSON.parse(readFileSync(join(leg.world, 'route-manifest.json'), 'utf8')) as { route: { sha256: string } };
      expect(names[0], leg.id).toBe(`water-${createHash('sha256').update(text).digest('hex').slice(0, 16)}.json`);
      expect(statSync(path).size, leg.id).toBeLessThan(300_000);
      const file = readSectionWater(JSON.parse(text), leg.routeId, manifest.route.sha256), seen = new Set<number>();
      for (const { cells, runs = [] } of file.bodies) { for (let n = 0; n < cells.length; n += 4) seen.add(key(cells[n]!, cells[n + 1]!)); for (let n = 0; n < runs.length; n += 4) for (let c = 0; c < runs[n + 2]!; c++) seen.add(key(runs[n]! + c, runs[n + 1]!)); }
      expect(seen.size, leg.id).toBe(cellCount(file)); expect(new WaterField(file).count, leg.id).toBe(seen.size); expect(seen.size, leg.id).toBeGreaterThan(100);
      expect(file.licences.some(l => l.includes('OpenStreetMap')), leg.id).toBe(true);
    }
    for (const leg of LEGS.slice(0, 7)) expect(waterOf(leg).names, leg.id).toEqual([]);
  });
  it('has the great waters of the drive, with the sea under the Confederation Bridge', () => {
    const cellsOf = (id: string, name: RegExp) => { const file = JSON.parse(readFileSync(waterOf(EAST.find(l => l.id === id)!).path, 'utf8')) as SectionWaterFile; return cellCount({ ...file, bodies: file.bodies.filter(b => name.test(b.name ?? '')) }); };
    for (const [id, name, cells] of [['ontario-kenora', /Lake of the Woods/, 5000], ['nipigon-geraldton', /Lake Nipigon/, 2500], ['nipigon-geraldton', /Helen Lake/, 5000], ['quebec-montreal', /Deux-Montagnes/, 3000], ['swift-current-moose-jaw', /Reed Lake/, 5000],
      ['portage-ste-anne', /Assiniboine/, 1000], ['aulac-borden-carleton', /Northumberland Strait/, 30_000]] as const) expect(cellsOf(id, name), `${id} ${name.source}`).toBeGreaterThan(cells);
  });
  it('is what the script makes of the saved map answers', { timeout: 180_000 }, ctx => {
    const leg = EAST.find(l => l.id === 'casselman-quebec')!;
    if (!rawChunks(leg, Infinity).names.length) return ctx.skip();
    expect(readFileSync(waterOf(leg).path, 'utf8')).toBe(waterText(section(leg, EAST).file));
  });
});

describe('tiles beside and over water', () => {
  // A lake shore, a lake beside a wide median, and the bridge over the strait.
  for (const [id, chainage, least] of [['kenora-dryden', 44_800, 150], ['swift-current-moose-jaw', 50_300, 400], ['aulac-borden-carleton', 57_500, 1000]] as const) it(`keeps the road of ${id} dry and the water whole at km ${chainage / 1000}`, { timeout: 180_000 }, async () => {
    const leg = EAST.find(l => l.id === id)!; expect(RACE_LEGS.some(l => l.id === id)).toBe(true);
    registerSection(leg.routeId, { water: readSectionWater(JSON.parse(readFileSync(waterOf(leg).path, 'utf8')), leg.routeId) });
    const sections = await driveSections(id), route = sections[0]!.route, [tile] = await prepareTiles(sections, route.frame, tiles => tiles.filter(t => chainage >= t.startChainage && chainage < t.endChainage));
    const heights = (pick: (kind: string) => boolean) => { const meshes = tile!.surfaces.filter(s => pick(s.kind)).map(s => new MeshHeights({ ...s.mesh, anchor: s.anchor })); return (x: number, z: number) => { const all = meshes.map(m => m.at(x, z)).filter(y => y !== undefined); return all.length ? Math.max(...all) : undefined; }; };
    const water = heights(kind => kind.startsWith('water-')), ground = heights(kind => kind === 'terrain'), field = waterFieldFor(route.id)!;
    expect(tile!.surfaces.filter(s => s.kind.startsWith('water-')).every(s => !s.solid)).toBe(true);
    let open = 0, under = 0;
    for (let s = tile!.startM + 40; s < tile!.endM - 40; s += 40) {
      const p = route.sample(s), nx = Math.cos(p.heading), nz = -Math.sin(p.heading), left = route.hasOppositeCarriageway(s) ? oppositeAt(route, s, p.width).vergeOuterM : -8.5;
      for (let d = left; d < 8.5; d += 2) { const w = water(p.x + nx * d, p.z + nz * d); if (w === undefined) continue; under++; expect(p.y - w, `${s.toFixed(0)} at ${d.toFixed(1)}`).toBeGreaterThan(p.structure === 'bridge' ? 1.4 : .3); }
      for (let d = -680; d <= 680; d += 40) {
        const x = p.x + nx * d, z = p.z + nz * d, at = field.at(x, z, 60); if (!at || at.share < .999) continue;
        const q = route.project(x, z, s, 1500); if (Math.abs(q.distance) < 60 || q.chainage < tile!.startM + 20 || q.chainage > tile!.endM - 20) continue;
        const w = water(x, z), g = ground(x, z), where = `${s.toFixed(0)} at ${d}`; open++;
        expect(w, where).toBeDefined(); expect(g, where).toBeDefined(); expect(g!, where).toBeLessThan(w! - .02);
        expect(Math.abs(w! - levelSurfaceY(route.frame, x, w!, z, at.levelM)), where).toBeLessThan(.15);
      }
    }
    expect(open).toBeGreaterThan(least / 4); if (id === 'aulac-borden-carleton') expect(under).toBeGreaterThan(200);
  });
});

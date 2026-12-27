/**
 * G15/G19: the land away from the road. The mountain tiles hold real heights and map cover, their
 * squares join without holes and pass under the road, and the trees stand where forest grows.
 */
import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { describe, expect, it } from 'vitest';
import { hillForestShare, HillForest, HILL_TREES_FROM_M, treesAt } from '../src/render/hill-forest';
import { LAND_COVER, LAND_NOISE_PX, LAND_PATTERN_M, LAND_PLACE, hillNoisePixels, LandState, createLandMaterial, createLandNoise } from '../src/render/land-shader';
import { Mountains, roadFinder } from '../src/render/mountains';
import { MOUNTAIN_TILES } from '../src/render/generated/mountain-tiles';
import { COVER, MOUNTAIN_SAMPLES, MountainTiles, mountainColumn, mountainLat, mountainLon, mountainRow, mountainTileAt, mountainTileUrl } from '../src/world/mountain-tiles';
import { LocalFrame } from '../src/world/geodesy';
import type { WorldRoute } from '../src/world/route';

const packaged: typeof fetch = async input => new Response(Uint8Array.from(readFileSync(`public${String(input)}`)));
const place = (lat: number, lon: number) => ({ column: mountainColumn(lon), row: mountainRow(lat) });

describe('mountain tiles', () => {
  it('cover the whole route with heights and cover that match the map', async () => {
    const tiles = new MountainTiles(packaged);
    const at = async (lat: number, lon: number) => { const { column, row } = place(lat, lon), t = (await tiles.load(mountainTileAt(Math.floor(column) >> 8, Math.floor(row) >> 8)!))!, i = (Math.round(row) - t.y * 256) * MOUNTAIN_SAMPLES + Math.round(column) - t.x * 256; return { height: t.heights[i]!, cover: t.cover[i]! }; };
    // Published summit heights, less what a 97 m grid loses on a sharp top.
    for (const [name, lat, lon, m] of [['Mount Cheam', 49.1858, -121.6817, 2104], ['Mount Sir Donald', 51.2614, -117.4306, 3284], ['Mount Rundle', 51.1242, -115.4700, 2948], ['Mount Temple', 51.3508, -116.2064, 3544]] as const) {
      let top = 0; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) top = Math.max(top, (await at(lat + i * .0009, lon + j * .0014)).height);
      expect(top, name).toBeGreaterThan(m - 150); expect(top, name).toBeLessThan(m + 60);
    }
    expect((await at(49.40, -123.29)).cover).toBe(COVER.water); // Howe Sound
    expect((await at(50.75, -120.70)).cover).toBe(COVER.water); // Kamloops Lake
    expect((await at(51.2350, -117.4500)).cover).toBe(COVER.ice); // the Illecillewaet Glacier
    expect((await at(49.2650, -123.0800)).cover).toBe(COVER.town); // Vancouver
  });
  it('share their edges with their neighbours', async () => {
    const tiles = new MountainTiles(packaged), pairs = MOUNTAIN_TILES.filter(t => mountainTileAt(t[0] + 1, t[1])).filter((_, i) => i % 23 === 0);
    expect(pairs.length).toBeGreaterThan(3);
    for (const info of pairs) { const a = (await tiles.load(info))!, b = (await tiles.load(mountainTileAt(info[0] + 1, info[1])!))!; for (let y = 0; y < MOUNTAIN_SAMPLES - 1; y++) expect(a.heights[y * MOUNTAIN_SAMPLES + 256]).toBe(b.heights[y * MOUNTAIN_SAMPLES]); }
    expect(mountainTileUrl(pairs[0]!)).toMatch(/^\/art\/mountain-tiles\/10-\d+-\d+-[0-9a-f]{12}\.bin$/);
    expect(mountainLon(mountainColumn(-120.5))).toBeCloseTo(-120.5, 9); expect(mountainLat(mountainRow(50.5))).toBeCloseTo(50.5, 9);
  });
});

describe('the mountains drawn from them', () => {
  it('stand in one piece from the car outwards, under the road and with room for the streamed ground', async () => {
    const engine = new NullEngine(), scene = new Scene(engine), frame = new LocalFrame({ lat: 51.30, lon: -117.52, height: 1300 });
    // A straight stretch of road at a set height through Rogers Pass.
    const route = { id: 'pass', length: 4000, frame, sample: (c: number) => ({ x: c - 2000, y: 0, z: 0, heading: Math.PI / 2 }) } as unknown as WorldRoute;
    const tiles = new MountainTiles(packaged), material = new StandardMaterial('land', scene), mountains = new Mountains(scene, new Mesh('root', scene), route, tiles, material, material, 1, 2, 900, 40000);
    for (let i = 0; i < 400 && !mountains.ready || i < 3; i++) { mountains.update(1, { x: 0, z: 0 }, 50); await new Promise(r => setTimeout(r, 2)); }
    expect(mountains.ready).toBe(true); expect(mountains.triangleCount).toBeLessThan(350_000);
    // Every place within 30 km has ground, once: probe the squares from above.
    const squares = mountains.meshes.map(m => { const p = m.getVerticesData('position')!, t = m.getIndices()!, count = Math.round(Math.sqrt(p.length / 3 + 4)) - 2; return { m, p, t, count }; });
    const triangles: Array<[number, number, number, number, number, number, number, number, number]> = [];
    for (const { m, p, t } of squares) for (let i = 0; i < t.length; i += 3) { const q = [0, 1, 2].flatMap(k => [p[t[i + k]! * 3]! + m.position.x, p[t[i + k]! * 3 + 1]! + m.position.y, p[t[i + k]! * 3 + 2]! + m.position.z]) as typeof triangles[number]; const area = Math.abs((q[3] - q[0]) * (q[8] - q[2]) - (q[5] - q[2]) * (q[6] - q[0])); if (area > 1) triangles.push(q); }
    const heightsAt = (x: number, z: number) => triangles.flatMap(([ax, ay, az, bx, by, bz, cx, cy, cz]) => { const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az), u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / det, v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / det; return u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9 ? [ay + u * (by - ay) + v * (cy - ay)] : []; });
    for (let i = 0; i < 60; i++) { const a = i * 2.4, r = 700 + i * 380, found = heightsAt(Math.cos(a) * r, Math.sin(a) * r); expect(found.length, `${r} m out`).toBeGreaterThan(0); expect(found.length).toBeLessThan(3); }
    for (let x = -1900; x <= 1900; x += 190) expect(Math.max(...heightsAt(x, 0))).toBeLessThan(-6);
    const near = roadFinder(route); expect(near(0, 500, 900).distance).toBeCloseTo(500, 0); expect(near(0, 950, 900).distance).toBe(900);
    mountains.clear(); expect(scene.meshes.length).toBe(1); engine.dispose();
  }, 60_000);
  it('show the trees of a square only while that square is what is drawn', async () => {
    const engine = new NullEngine(), scene = new Scene(engine), frame = new LocalFrame({ lat: 51.30, lon: -117.52, height: 1300 }), shown = new Map<string, boolean>();
    const route = { id: 'pass', length: 4000, frame, sample: (c: number) => ({ x: c - 2000, y: 0, z: 0, heading: Math.PI / 2 }) } as unknown as WorldRoute, material = new StandardMaterial('land', scene);
    const forest = { show: (key: string, on: boolean) => { shown.set(key, on); }, add: (_: unknown, key: string) => { planted.add(key); return () => { planted.delete(key); }; } } as unknown as HillForest, planted = new Set<string>();
    const mountains = new Mountains(scene, new Mesh('root', scene), route, new MountainTiles(packaged), material, material, 1, 2, 900, 40000, forest); let waiting = 0, drawn = 0;
    for (let i = 0; i < 20_000 && (i < 3 || !mountains.ready); i++) {
      mountains.update(1, { x: 0, z: 0 }, .01); if (i % 20 === 0) await new Promise(r => setTimeout(r, 0));
      const names = new Set(mountains.meshes.map(m => m.name)); for (const key of planted) { const on = names.has(`mountains-${key}`); if (shown.get(key) !== on) throw new Error(`${key} has its trees ${on ? 'hidden' : 'in the air'}`); if (on) drawn++; else waiting++; }
    }
    expect(mountains.ready).toBe(true); expect(waiting).toBeGreaterThan(0); expect(drawn).toBeGreaterThan(0); for (const key of planted) expect(shown.get(key)).toBe(true); engine.dispose();
  }, 60_000);
});

describe('forest on the land', () => {
  const spots = Array.from({ length: 900 }, (_, i) => ({ x: (i % 30) * 311 + 5, z: Math.floor(i / 30) * 287 + 9 }));
  /** Average share of trees over many places with the same height, slope and climate [dry, wet, Rockies]. */
  const share = (sea: number, climate: readonly [number, number, number], tilt = .12, sunny = 0, cover: readonly [number, number, number] = [0, 0, 0]) => spots.reduce((sum, s) => sum + treesAt({ ...s, tilt, sunny, place: [sea, ...climate], cover: [...cover, 1000] }).trees, 0) / spots.length;
  const COAST = [0, 0, 0] as const, DRY = [1, 0, 0] as const, WET = [0, 1, 0] as const, ROCKIES = [0, 0, 1] as const;
  it('grows up to the tree line of each region and not on cliffs, and only high or on shady slopes in the dry interior', () => {
    expect(share(500, COAST)).toBeGreaterThan(.85); expect(share(1900, COAST)).toBeLessThan(.05); expect(share(1500, WET)).toBeGreaterThan(.8); expect(share(2400, WET)).toBeLessThan(.05); expect(share(1900, ROCKIES)).toBeGreaterThan(.6); expect(share(2600, ROCKIES)).toBeLessThan(.02);
    expect(share(500, COAST, .6)).toBeLessThan(.02);
    expect(share(450, DRY, .1, .4)).toBeLessThan(.1); expect(share(450, DRY, .1, -.4)).toBeGreaterThan(share(450, DRY, .1, .4)); expect(share(1300, DRY)).toBeGreaterThan(.7);
  });
  it('follows the map where the map knows', () => {
    expect(share(450, DRY, .02, 0, [0, 1, 1])).toBeGreaterThan(.95); expect(share(500, COAST, .1, 0, [0, 1, 0])).toBe(0); expect(share(100, COAST, 0, 0, [-1, 1, 0])).toBe(0);
  });
  it('plants trees on the slope, away from the planted ones, the same each time, fewer on a weak computer', () => {
    const engine = new NullEngine(), context = { drawImage() {}, clearRect() {}, save() {}, restore() {}, scale() {}, canvas: {}, createImageData: () => ({ data: [] }), putImageData() {} };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), n = 41, step = 25, positions: number[] = [], normals: number[] = [], indices: number[] = [], at: number[] = [], cover: number[] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { positions.push(c * step, c * step * .4, r * step); normals.push(-.37, .93, 0); at.push(600 + c * step * .4, 0, 0, 0); cover.push(0, 1, 1, c * step); }
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c; indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const ground = new Mesh('slope', scene), data = new VertexData(); Object.assign(data, { positions, normals, indices }); data.applyToMesh(ground); ground.setVerticesData(LAND_PLACE, at, false, 4); ground.setVerticesData(LAND_COVER, cover, false, 4);
    const plant = () => { const forest = new HillForest(scene, new LandState()); (forest as unknown as { painted: number }).painted = 99; (forest as unknown as { paint(): void }).paint = () => {}; forest.setShare(1); const clear = forest.add([{ mesh: ground }], 'a'); for (let i = 0; i < 200 && !forest.meshes.length; i++) forest.update(20); return { forest, clear, foot: [...forest.meshes[0]!.getVerticesData('position')!] }; };
    const a = plant(), b = plant(), trees = a.foot.length / 12;
    expect(trees).toBeGreaterThan(4000); expect(trees).toBeLessThan(9000); expect(a.foot).toEqual(b.foot);
    // The wide index also for a small stand: WebGPU makes a shader for each width, and it would come in the middle of a drive.
    expect(a.forest.meshes[0]!.getIndices()).toBeInstanceOf(Uint32Array);
    for (let i = 0; i < a.foot.length; i += 12) { expect(a.foot[i]!).toBeGreaterThan(HILL_TREES_FROM_M - 1); expect(Math.abs(a.foot[i + 1]! + .6 - a.foot[i]! * .4)).toBeLessThan(.01); }
    b.forest.show('a', false); expect(b.forest.meshes[0]!.isEnabled()).toBe(false); b.forest.setShare(.4); expect(b.forest.meshes[0]!.isEnabled()).toBe(false); b.forest.show('a', true); expect(b.forest.meshes[0]!.isEnabled()).toBe(true);
    a.forest.setShare(.4); expect(a.forest.meshes[0]!.subMeshes[0]!.indexCount / 6).toBeCloseTo(trees * .4, -1);
    a.forest.setShare(0); expect(a.forest.meshes[0]!.isEnabled()).toBe(false); a.clear(); expect(a.forest.meshes).toHaveLength(0);
    expect(hillForestShare({ trees: 150, farView: 0 })).toBe(0); expect(hillForestShare({ trees: 600, farView: .6 })).toBeLessThan(hillForestShare({ trees: 1400, farView: 1 }));
    engine.dispose();
  });
});

describe('the land shader', () => {
  it('is written out whole in both shading languages', () => {
    const engine = new NullEngine(), scene = new Scene(engine), material = createLandMaterial(scene, 'land', new LandState(), createLandNoise(scene)), plugin = material.pluginManager!.getPlugin('LandSurface')! as unknown as { getCustomCode(type: string, language: number): Record<string, string> };
    for (const language of [0, 1]) {
      const code = ['vertex', 'fragment'].flatMap(type => Object.values(plugin.getCustomCode(type, language))).join('\n');
      expect(code).not.toMatch(/\b(num|two|tri|quad|Num|Tri|tex|dx|dy|eye)\b\s*[(=\w]|\b[uv]_\w|undefined|NaN|turfTown/);
      expect(code).toMatch(language ? /textureSample/ : /texture2D/); if (language) expect(code).not.toMatch(/\bvec[234]\(|\bfloat /); else expect(code).not.toMatch(/\blet |vec[234]f/);
    }
    engine.dispose();
  });
  it('reads noise that repeats without a seam within the floating origin\'s step', () => {
    const p = hillNoisePixels(), n = LAND_NOISE_PX; for (const period of [16, 128, 512, 1024, 4096]) expect(LAND_PATTERN_M % period).toBe(0);
    for (const channel of [0, 1, 3]) { let inside = 0, seam = 0; for (let y = 0; y < n; y++) { inside += Math.abs(p[(y * n + 100) * 4 + channel]! - p[(y * n + 101) * 4 + channel]!); seam += Math.abs(p[(y * n + n - 1) * 4 + channel]! - p[y * n * 4 + channel]!); } expect(seam).toBeLessThan(inside * 1.6); }
  });
});

it('G16 keeps the same shuffled hill tree prefix, including ties, without a comparison per pair', async () => {
  const { sortedOffsets } = await import('../src/render/look/blade-order');
  const trees: number[] = [], count = 8201;
  let seed = 1337;
  const offsets = Uint32Array.from({length: count}, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const start = trees.length;
    trees.push(1, 2, 3, 0, 1, -1, 0, 1, 0, 1, i % 11 ? seed / 4294967296 : .25, 0, 1, 0);
    return start + 10;
  });
  const expected = offsets.slice().sort((a, b) => trees[a]! - trees[b]!);
  const order = sortedOffsets(trees, offsets, new Uint32Array(count), new Uint32Array(1024));
  expect(order).toBe(offsets);
  expect(order).toEqual(expected);
});

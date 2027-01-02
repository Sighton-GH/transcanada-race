import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { DrawCandidates } from '../src/render/draw-candidates';
import { loadFarTile, tilesNear } from '../src/render/far-terrain';
import { Forest } from '../src/render/look/forest';
import { FOREST_UNIFORMS, type ForestState } from '../src/render/look/forest-shaders';
import { Verge } from '../src/render/look/verge';
import { VERGE_COLUMNS, VERGE_OFFSETS_M, VERGE_ROW_M, VERGE_STRIPS } from '../src/render/look/verge-strips';
import { solveGarageCameraPose } from '../src/render/menu-camera';
import { scannedSurface } from '../src/render/surface-materials';
import { routeRules } from '../scripts/route-headers.mjs';

// Regressions found by the bug hunt of 25 December 2026: what is fetched, drawn and kept (G22, G24).
let engine: NullEngine | null = null, scene: Scene;
const stage = () => { engine = new NullEngine(); return scene = new Scene(engine); };
afterEach(() => { if (engine) { scene.dispose(); engine.dispose(); engine = null; } vi.restoreAllMocks(); });

it('draws a mesh in the very frame it is made', () => {
  const s = stage(); s.activeCamera = new FreeCamera('eye', Vector3.Zero(), s); new DrawCandidates(s, new TransformNode('root', s), []);
  const listed = () => { const c = s.getActiveMeshCandidates(); return Array.from({ length: c.length }, (_, i) => c.data[i]!.name); };
  new Mesh('first', s); expect(listed()).toEqual(['first']); new Mesh('second', s); expect(listed()).toEqual(['first', 'second']);
});

it('grows the grass on both sides of the road together, the nearest first', () => {
  const s = stage(), rows = 200, p = new Float32Array(VERGE_STRIPS * rows * VERGE_COLUMNS * 3).fill(NaN);
  for (const strip of [0, 1]) for (let r = 0; r < rows; r++) VERGE_OFFSETS_M.forEach((d, c) => p.set([(strip ? 1 : -1) * (8 + d), 0, r * VERGE_ROW_M], ((strip * rows + r) * VERGE_COLUMNS + c) * 3));
  const verge = new Verge(s, new TransformNode('root', s), Object.fromEntries(FOREST_UNIFORMS.map(u => [u, 0])) as unknown as ForestState); verge.setDetail(4); verge.addTile('a', p, { lon: -123, lat: 49.3, seaOffsetM: 0 } as never, 30);
  for (let i = 0; i < 4; i++) verge.update(0, 200);
  const sides = new Set(s.meshes.filter(m => m.name === 'verge-blades').map(m => { m.refreshBoundingInfo({}); return Math.sign(m.position.x || m.getBoundingInfo().boundingBox.centerWorld.x); })); expect(sides).toEqual(new Set([-1, 1]));
});

describe('downloads', () => {
  it('fetches only the colour of the ground at the two lowest levels, and the rest when a level needs it', () => {
    const s = stage(), ground = scannedSurface(s, 'x', 'clean_asphalt', 3, false);
    ground.setDetail(true, 4, false); expect(ground.textures.map(t => t.name)).toEqual(['x-diffuse']); expect(ground.material.metallicTexture).toBeNull();
    ground.setDetail(true, 8, true); expect(ground.textures.map(t => t.name)).toEqual(['x-diffuse', 'x-normal', 'x-arm']); ground.setDetail(true, 4, false); expect(ground.textures).toHaveLength(3); ground.dispose();
  });
  it('leaves the near trees\' pictures and models alone below Medium', () => {
    const s = stage(), load = vi.fn(async () => new ArrayBuffer(0)), forest = new Forest(s, new TransformNode('root', s), load as never), near = () => s.textures.filter(t => /near-/.test(t.name)).length;
    forest.setDetail(1); expect(near()).toBe(0); expect(load).not.toHaveBeenCalled(); forest.setDetail(2); expect(near()).toBe(2); expect(load).toHaveBeenCalledTimes(1); forest.setDetail(1); forest.setDetail(2); expect(load).toHaveBeenCalledTimes(1); forest.dispose();
  });
  it('asks again for a piece of the far land that failed', async () => {
    const tile = tilesNear(49.3, -123.1)[0]!, fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    expect(await loadFarTile(tile, fetcher as typeof fetch)).toBeNull(); expect(await loadFarTile(tile, fetcher as typeof fetch)).toBeNull(); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('lets a browser keep every file whose name carries its sum, and none that changes in place', () => {
    const headers = readFileSync('public/_headers', 'utf8'), kept = headers.split(/\n(?=\/)/).filter(rule => rule.includes('immutable')).map(rule => rule.split('\n')[0]!);
    expect(headers.match(/^\//gm)!.length).toBeLessThan(80); // Cloudflare reads at most 100 rules.
    const covers = (path: string) => kept.some(rule => new RegExp(`^${rule.replace(/[.]/g, '\\.').replace(/:\w+/g, '[^/]+').replace('*', '.*')}$`).test(path));
    for (const folder of ['trees', 'ground', 'far-terrain', 'materials', 'mountain-tiles', 'fonts']) for (const file of readdirSync(`public/art/${folder}`)) { expect(file).toMatch(/[0-9a-f]{12,}\./); expect(covers(`/art/${folder}/${file}`), file).toBe(true); }
    for (const path of ['/world/land/cell-1_m2-abc.json', '/world/legs/golden-banff/stream-pilot/tile-ab.bin', '/world/legs/golden-banff/terrain-ab.json', '/map/highway-1-map-ab.json']) expect(covers(path), path).toBe(true);
    for (const path of ['/world/route-manifest.json', '/world/stream-pilot/manifest.json', '/world/legs/golden-banff/route-manifest.json', '/world/legs/golden-banff/stream-pilot/manifest.json', '/index.html']) expect(covers(path), path).toBe(false);
    const rules = routeRules('public'); expect(rules).toMatch(/^\/world\/route-[0-9a-f]+\.json\n {2}Cache-Control: public, max-age=31536000, immutable\n/); expect(rules).not.toContain('manifest');
  });
});

it('ships generated files whose names carry the sum of what is in them', () => {
  const wrong: string[] = []; let read = 0;
  for (const entry of readdirSync('public', { recursive: true, withFileTypes: true })) {
    const sum = /-([0-9a-f]{12,64})\.[a-z0-9]+$/.exec(entry.name)?.[1]; if (!sum || !entry.isFile()) continue;
    read++; if (!createHash('sha256').update(readFileSync(join(entry.parentPath, entry.name))).digest('hex').startsWith(sum)) wrong.push(entry.name);
  }
  expect(wrong).toEqual([]); expect(read).toBeGreaterThan(200);
});

it('stands the car in the upper part of an upright phone while the garage is open', () => {
  const car = new Vector3(100, 20, 300), pose = solveGarageCameraPose({ vehiclePosition: car, heading: .4, arcRadians: 0 }), forward = pose.target.subtract(pose.position).normalize(), to = new Vector3(car.x, car.y, car.z).subtract(pose.position).normalize();
  const up = Math.tan(Math.asin(to.y) - Math.asin(forward.y)) / Math.tan(.4); expect(up).toBeGreaterThan(.5); expect(up).toBeLessThan(.8); // The showroom camera sees .8 radians from top to bottom.
  expect(Math.atan2(to.x, to.z)).toBeCloseTo(Math.atan2(forward.x, forward.z));
});

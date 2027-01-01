import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { airMass, daylight, horizonHaze, skyRadiance, sunLight, toDisplay } from '../src/render/sky-model';
import * as skyModel from '../src/render/sky-model';
import { FarTerrain, farClimate, farHeightAt, heightOffset, nearRoadIndex, occluderClearM, sampleLine, tilesNear, type FarGrid } from '../src/render/far-terrain';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { Atmosphere, FAR_LAYER, NEAR_LAYERS } from '../src/render/atmosphere';
import { QUALITY } from '../src/render/quality';
import { LocalFrame } from '../src/world/geodesy';
import type { WorldRoute } from '../src/world/route';
import { registerJoinedRoute } from '../src/world/route-sections';

const up = { x: 0, y: 1, z: 0 };
const sunAt = (deg: number) => ({ x: Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180), z: 0 });
const blueness = (c: number[]) => c[2]! / Math.max(1e-6, c[0]!);

describe('sky model', () => {
  it('is blue overhead at midday and warm toward a low sun', () => {
    const noon = skyRadiance(up, sunAt(60));
    expect(blueness(noon)).toBeGreaterThan(2.5);
    const towardSunset = skyRadiance({ x: 1, y: 0.03, z: 0 }, sunAt(4));
    expect(towardSunset[0]).toBeGreaterThan(towardSunset[2]! * 4);
    // The horizon is paler (closer to white) than the zenith at midday.
    const haze = horizonHaze(sunAt(60));
    expect(blueness(haze)).toBeLessThan(blueness(noon));
    expect(Math.min(...haze)).toBeGreaterThan(Math.min(...noon));
  });
  it('dims to a dark night sky and keeps every value finite', () => {
    for (const deg of [-30, -10, -2, 0, 2, 10, 45, 89]) for (const dir of [up, { x: 0.8, y: 0.1, z: 0.59 }, { x: -1, y: 0, z: 0 }, { x: 0, y: -0.5, z: 0.87 }]) {
      for (const v of skyRadiance(dir, sunAt(deg), 1.5, 0.3)) expect(Number.isFinite(v) && v >= 0).toBe(true);
    }
    expect(Math.max(...skyRadiance(up, sunAt(-20)))).toBeLessThan(0.02);
    expect(daylight(-0.3)).toBe(0); expect(daylight(0.5)).toBe(1);
    expect(sunLight(sunAt(-10)).intensity).toBe(0);
    expect(airMass(1)).toBeCloseTo(1, 1); expect(airMass(0)).toBeGreaterThan(30);
  });
  it('turns the sun orange near the horizon and dims it under cloud', () => {
    const noon = sunLight(sunAt(60)), low = sunLight(sunAt(3)), cloudy = sunLight(sunAt(60), 1, 1);
    expect(noon.colour[2]).toBeGreaterThan(0.7); expect(low.colour[2]).toBeLessThan(0.2);
    expect(cloudy.intensity).toBeLessThan(noon.intensity * 0.3);
    expect(toDisplay([0, 0.18, 10]).every(v => v >= 0 && v <= 1)).toBe(true);
  });
});

describe('far terrain', () => {
  it('packages every generated tile with matching size and hash', () => {
    expect(FAR_TERRAIN_TILES.tiles.length).toBeGreaterThan(50);
    for (const t of FAR_TERRAIN_TILES.tiles) {
      const bytes = readFileSync('public' + t.url);
      expect(bytes.length).toBe(t.bytes);
      expect(t.columns * t.rows * 2).toBe(bytes.length);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(t.sha256);
    }
    expect(FAR_TERRAIN_TILES.attribution).toMatch(/Open Government Licence/);
  });
  it('holds the real peaks along the drive from Howe Sound to Banff', () => {
    const grids = new Map<string, FarGrid>();
    const heightAt = (lat: number, lon: number) => {
      for (const t of tilesNear(lat, lon, 0)) {
        let g = grids.get(t.url);
        if (!g) { const b = readFileSync('public' + t.url); g = { west: t.west, south: t.south, columns: t.columns, rows: t.rows, dLon: FAR_TERRAIN_TILES.dLon, dLat: FAR_TERRAIN_TILES.dLat, heights: new Int16Array(b.buffer, b.byteOffset, b.length / 2) }; grids.set(t.url, g); }
        const h = farHeightAt(g, lat, lon); if (h !== null) return h;
      }
      return null;
    };
    const peak = (lat: number, lon: number) => { let max = -Infinity; for (let a = -0.02; a <= 0.02; a += 0.002) for (let b = -0.03; b <= 0.03; b += 0.003) max = Math.max(max, heightAt(lat + a, lon + b) ?? -Infinity); return max; };
    // Mount Baker (3,286 m), Cheam Peak (2,107 m), Mount Garibaldi (2,678 m), Mount Sir Donald (3,284 m),
    // Mount Temple (3,543 m): the coarse grid keeps most of each summit.
    expect(peak(48.777, -121.813)).toBeGreaterThan(2900);
    expect(peak(49.183, -121.684)).toBeGreaterThan(1800);
    expect(peak(49.85, -123.0)).toBeGreaterThan(2300);
    expect(peak(51.255, -117.43)).toBeGreaterThan(2800);
    expect(peak(51.351, -116.208)).toBeGreaterThan(3100);
    // Howe Sound off Horseshoe Bay is sea; Kamloops sits low in the Thompson valley.
    expect(heightAt(49.37, -123.32)).toBeLessThan(2);
    expect(heightAt(50.676, -120.34)).toBeLessThan(500);
    expect(heightAt(10, 10)).toBeNull();
    // Every place on the drive has tiles all around it.
    for (const [lat, lon] of [[49.37, -123.27], [49.38, -121.44], [50.68, -120.34], [51.0, -118.2], [51.18, -115.57]] as const)
      expect(tilesNear(lat!, lon!, 60).length).toBeGreaterThanOrEqual(4);
  });
  it('measures the sea-level to route height offset from the route itself', () => {
    const heights = new Int16Array(4 * 4).fill(100);
    const grid: FarGrid = { west: -123.3, south: 49.3, dLon: 0.1, dLat: 0.1, columns: 4, rows: 4, heights };
    const frame = new LocalFrame({ lat: 49.4, lon: -123.2, height: 0 });
    const route = { length: 5000, frame, sample: (c: number) => frame.toLocal({ lat: 49.4 + c / 1e6, lon: -123.2, height: 100 - 17 }) } as unknown as WorldRoute;
    expect(heightOffset(grid, route)).toBeCloseTo(-17, 0);
  });
  it('tells the climates of the route apart, and how wide its corridor draws', () => {
    expect(farClimate(-120.3).dry).toBeGreaterThan(0.9); expect(farClimate(-116.2).rockies).toBeGreaterThan(0.9); expect(farClimate(-123).coast).toBeGreaterThan(0.9); expect(farClimate(-118.5).wet).toBeGreaterThan(0.9);
    // The canyon runs due north: wooded at Yale and Boston Bar, dry from Lytton on, all at one longitude.
    expect(farClimate(-121.42, 49.56).coast).toBeGreaterThan(0.99); expect(farClimate(-121.45, 49.86).coast).toBeGreaterThan(0.9); expect(farClimate(-121.3, 50.42).dry).toBeGreaterThan(0.9);
    expect(occluderClearM('hwy1-golden-banff-dev-v1')).toBeGreaterThan(5000); expect(occluderClearM('horseshoe-hope')).toBe(600);
  });
});

describe('far land around the road', () => {
  /** A steep valley: the road runs north along its floor, between grid lines that stand on the walls. */
  function valley(id: string) {
    const frame = new LocalFrame({ lat: 50.25, lon: -122.625, height: 0 }), columns = 126, rows = 126, dLon = 0.006, dLat = 0.004;
    const heights = new Int16Array(columns * rows).fill(900), info = FAR_TERRAIN_TILES.tiles[0]!;
    const at = { x: 217, z: 0 }, route = { id, length: 6000, frame, sample: (c: number) => ({ x: at.x, y: 100, z: c - 3000, heading: 0 }) } as unknown as WorldRoute;
    const grid: FarGrid = { west: -123, south: 50, dLon, dLat, columns, rows, heights };
    return { frame, route, grid, info, at };
  }
  /** Rough ground far along the route from the frame's origin, where up is no longer the frame's y axis. */
  function farAway() {
    const v = valley('far-away'), frame = new LocalFrame({ lat: 47, lon: -127, height: 0 }), road = frame.toLocal({ lat: 50.25, lon: -122.625, height: 100 });
    return { ...v, frame, grid: { ...v.grid, heights: v.grid.heights.map((_, i) => 200 + (i * 7919) % 1500) }, route: { ...v.route, frame, sample: (c: number) => ({ ...road, z: road.z + c - 3000, heading: 0 }) } as unknown as WorldRoute };
  }
  function build(step: number, id = 'valley', v = valley(id)) {
    const engine = new NullEngine(), context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), far = new FarTerrain(scene, new TransformNode('world', scene), v.route, FAR_LAYER, NEAR_LAYERS);
    const inner = far as unknown as { builtFrame: unknown; offset: number; buildTile(i: unknown, g: FarGrid, s: number): Generator };
    inner.builtFrame = v.frame; inner.offset = 0; const job = inner.buildTile(v.info, v.grid, step); while (!job.next().done);
    const mesh = far.meshes[0]!, positions = mesh.getVerticesData('position')!, indices = mesh.getIndices()!;
    return { ...v, engine, far, positions, indices };
  }
  /** Height of the drawn surface over a place, or null where nothing is drawn. */
  function surface(b: { positions: ArrayLike<number>; indices: ArrayLike<number> }, x: number, z: number) {
    const p = b.positions, t = b.indices;
    for (let i = 0; i < t.length; i += 3) {
      const [a, c, d] = [t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3] as [number, number, number], ax = p[a]!, az = p[a + 2]!, bx = p[c]! - ax, bz = p[c + 2]! - az, cx = p[d]! - ax, cz = p[d + 2]! - az, det = bx * cz - cx * bz;
      const u = ((x - ax) * cz - cx * (z - az)) / det, w = (bx * (z - az) - (x - ax) * bz) / det;
      if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) return p[a + 1]! + u * (p[c + 1]! - p[a + 1]!) + w * (p[d + 1]! - p[a + 1]!);
    }
    return null;
  }
  it('draws whole tiles to their last sample at every step, so neighbours meet', () => {
    for (const step of [1, 2, 3]) { const line = sampleLine(126, step); expect(line[0]).toBe(0); expect(line.at(-1)).toBe(125); expect(new Set(line).size).toBe(line.length); }
  });
  for (const step of [2, 3]) it(`never passes over the road, and has no holes around it, at step ${step}`, () => {
    const b = build(step);
    for (let z = -2900; z <= 2900; z += 290) expect(surface(b, b.at.x, z)!).toBeLessThan(100);
    for (let x = -3000; x <= 3000; x += 370) for (let z = -3900; z <= 3900; z += 610) expect(surface(b, x, z)).not.toBeNull();
    expect(surface(b, b.at.x + 3000, 0)!).toBeGreaterThan(850);
    b.far.dispose(); b.engine.dispose();
  });
  for (const step of [2, 3]) it(`leaves no crack where the full grid by the road meets the coarse one, far from the frame's origin, at step ${step}`, () => {
    const b = build(step, '', farAway()), uses = new Map<string, [number, number]>(), p = b.positions, once = new Set<string>();
    for (let i = 0; i < b.indices.length; i += 3) for (const [s, t] of [[0, 1], [1, 2], [2, 0]] as const) {
      const u = b.indices[i + s]!, w = b.indices[i + t]!, key = `${Math.min(u, w)},${Math.max(u, w)}`;
      if (uses.has(key)) once.delete(key); else { uses.set(key, [u, w]); once.add(key); }
    }
    const at = (i: number) => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!] as const, edges = [...once].map(key => uses.get(key)!), ends = [...new Set(edges.flat())];
    let checked = 0, worst = 0;
    for (const [u, w] of edges) {
      const [ax, ay, az] = at(u), [bx, by, bz] = at(w), dx = bx - ax, dz = bz - az, flat = dx * dx + dz * dz;
      if (flat < 600 ** 2) continue; // A coarse edge: every fine vertex along it has to lie on it.
      for (const i of ends) { const [x, y, z] = at(i), t = ((x - ax) * dx + (z - az) * dz) / flat; if (t < .1 || t > .9 || Math.hypot(x - ax - dx * t, z - az - dz * t) > 150) continue; checked++; worst = Math.max(worst, Math.hypot(x - ax - dx * t, y - ay - (by - ay) * t, z - az - dz * t)); }
    }
    expect(checked).toBeGreaterThan(8); expect(worst).toBeLessThan(.5); // It was up to tens of metres of sky.
    b.far.dispose(); b.engine.dispose();
  });
  it('keeps the depth-only copy clear of the corridor each section of a joined race draws', () => {
    registerJoinedRoute('far-test-joined', [{ routeId: 'hwy1-hope-cache-creek-dev-v1', startM: 0, endM: 3000, offsetM: 0 }, { routeId: 'hwy1-golden-banff-dev-v1', startM: 3000, endM: 40000, offsetM: 3000 }]);
    const near = nearRoadIndex({ id: 'far-test-joined', length: 40000, sample: (c: number) => ({ x: 0, y: 0, z: c }) } as unknown as WorldRoute);
    expect(near(4000, -500).corridor).toBe(false); expect(near(4000, 20000).corridor).toBe(true); expect(near(6000, 20000).corridor).toBe(false);
    expect(near(500, 100)).toMatchObject({ corridor: true }); expect(near(4000, 20000).cap).toBe(Infinity);
  });
});

describe('atmosphere on the renderer scene', () => {
  const fixtures: { scene: Scene; engine: NullEngine; atmosphere: Atmosphere }[] = [];
  afterEach(() => { for (const f of fixtures.splice(0)) { f.atmosphere.dispose(); f.scene.dispose(); f.engine.dispose(); } });
  function fixture() {
    const engine = new NullEngine();
    const context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), drawImage() {}, canvas: {} };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), frame = new LocalFrame({ lat: 49.37, lon: -123.27, height: 0 });
    const route = { id: 'fixture', length: 1000, frame, sample: (c: number) => ({ x: 0, y: 0, z: c, lat: 49.37, lon: -123.27 }) } as unknown as WorldRoute;
    const atmosphere = new Atmosphere(scene, new TransformNode('world', scene), route);
    fixtures.push({ scene, engine, atmosphere });
    return { scene, atmosphere };
  }
  it('keeps shadow fill on an overcast night across quality levels (G13)', () => {
    for (const quality of [QUALITY.Low, QUALITY.High, QUALITY.Extreme]) {
      const { atmosphere } = fixture();
      atmosphere.setQuality(quality);
      atmosphere.update({ sun: sunAt(-25), overcast: 1, fog: 0, rain: 1, timeS: 0, season: 'summer' });
      expect(atmosphere.skyLight[1]).toBeGreaterThan(.004);
      expect(atmosphere.skyLight[1]).toBeLessThan(.012);
    }
  });
  it('keeps unlit surfaces dark under clear and rainy midnight skies (G13, G23)', () => {
    const { atmosphere } = fixture();
    for (const overcast of [0, 1]) {
      atmosphere.update({ sun: sunAt(-25), overcast, fog: 0, rain: overcast, timeS: 0, season: 'summer' });
      expect(atmosphere.skyLight[1]).toBeGreaterThan(0);
      expect(atmosphere.skyLight[1] + atmosphere.sunLight[1]).toBeLessThan(.02);
      expect(atmosphere.sunLight[1] > 0).toBe(overcast === 0);
    }
  });
  it('keeps compatible far-view passes through adaptive profile changes without losing their render list', () => {
    const { scene, atmosphere } = fixture(), caps=scene.getEngine().getCaps();
    caps.maxMSAASamples=1;caps.textureHalfFloatRender=false;
    atmosphere.setQuality(QUALITY.High);
    const first=scene.customRenderTargets[0]!, listed=first.renderList, layer=scene.layers.find(l=>l.name==='far-view-background');
    expect(layer).toBeDefined();
    for(const profile of [QUALITY.High,{...QUALITY.High,viewDistance:2400,trees:400,farTerrainStep:3}]){
      atmosphere.setQuality(profile);
      expect(scene.customRenderTargets).toHaveLength(1);expect(scene.customRenderTargets[0]===first).toBe(true);
      expect(first.renderList===listed).toBe(true);expect(scene.layers.find(l=>l.name==='far-view-background')===layer).toBe(true);
    }
    atmosphere.setQuality({...QUALITY.High,farView:.5});
    const smaller=scene.customRenderTargets[0]!;expect(smaller!==first).toBe(true);
    caps.maxMSAASamples=4;atmosphere.setQuality({...QUALITY.High,farView:.5});
    const smoothed=scene.customRenderTargets[0]!;expect(smoothed!==smaller).toBe(true);expect(smoothed.samples).toBe(4);
    // An HDR format change must rebuild, unlike an unchanged layout.
    caps.textureHalfFloatRender=true;atmosphere.setQuality({...QUALITY.High,farView:.5});
    expect(atmosphere.farPicture===scene.customRenderTargets[0]).toBe(true);
    expect(scene.customRenderTargets[0]!==smoothed).toBe(true);
    atmosphere.setQuality(QUALITY.Minimum);expect(scene.customRenderTargets).toHaveLength(0);
    expect(scene.layers.some(l=>l.name==='far-view-background')).toBe(false);
  });
  it('sizes the far view again when the window grows or a phone is turned', () => {
    const { scene, atmosphere } = fixture(); scene.getEngine().getCaps().maxMSAASamples = 4; atmosphere.setQuality(QUALITY.High); new FreeCamera('eye', Vector3.Zero(), scene);
    const engine = scene.getEngine() as NullEngine, drawn = () => { const far = scene.customRenderTargets[0]!; return [far.getRenderWidth(), far.getRenderHeight()]; }; let screen = [800, 400];
    engine.getRenderWidth = () => screen[0]!; engine.getRenderHeight = () => screen[1]!;
    // Every pixel of the screen: a share given to Babylon came out as the next power of two below it, 1024 x 1024 on a screen of 1920 x 1080.
    for (const [size, far] of [[[1920, 1080], [1920, 1080]], [[800, 400], [800, 400]], [[400, 800], [400, 800]]]) { screen = size!; scene.onBeforeRenderObservable.notifyObservers(scene); expect(drawn()).toEqual(far); expect(scene.customRenderTargets[0]!.samples).toBe(4); }
    atmosphere.setScale(.25); scene.onBeforeRenderObservable.notifyObservers(scene); expect(drawn()).toEqual([100, 200]);
  });
  it('draws the far view at the share of the screen its level asks for, and no finer than the screen where the near scene is', () => {
    const { scene, atmosphere } = fixture(); new FreeCamera('eye', Vector3.Zero(), scene);
    const engine = scene.getEngine() as NullEngine; engine.getRenderWidth = () => 2560; engine.getRenderHeight = () => 1440;
    const drawn = () => { scene.onBeforeRenderObservable.notifyObservers(scene); const far = scene.customRenderTargets[0]!; return [far.getRenderWidth(), far.getRenderHeight()]; };
    for (const level of [QUALITY.Low, QUALITY.Medium, QUALITY.High, QUALITY.Ultra]) { atmosphere.setQuality(level); expect(drawn()).toEqual([Math.round(2560 * level.farView), Math.round(1440 * level.farView)]); }
    // Extreme draws a screen of 2560 x 1440 at 3200 x 1800 (renderer.ts, applyScale).
    engine.getRenderWidth = () => 3200; engine.getRenderHeight = () => 1800; atmosphere.setQuality(QUALITY.Extreme); atmosphere.setScale(1 / QUALITY.Extreme.scale); expect(drawn()).toEqual([2560, 1440]);
  });
  it('draws the clouds into a picture of their own, half as wide and high, where the far view is as fine as the screen', () => {
    const { scene, atmosphere } = fixture(), engine = scene.getEngine() as NullEngine; new FreeCamera('eye', Vector3.Zero(), scene);
    let screen = [2560, 1440]; engine.getRenderWidth = () => screen[0]!; engine.getRenderHeight = () => screen[1]!; engine.getCaps().textureHalfFloatRender = true;
    const pictures = () => scene.customRenderTargets.map(t => [t.name, t.getRenderWidth(), t.getRenderHeight()]), last = () => scene.customRenderTargets.at(-1)!.renderList!.at(-1)!.name;
    const mesh = (name: string) => scene.getMeshByName(name)!, extra = () => scene.meshes.filter(m => /^sky-/.test(m.name)).map(m => m.name);
    for (const level of [QUALITY.High, QUALITY.Ultra, QUALITY.Extreme]) {
      atmosphere.setQuality(level); atmosphere.setScale(1);
      // The clouds first: the far view reads them in the same frame.
      expect(pictures()).toEqual([['sky-clouds', 1280, 720], ['far-view', 2560, 1440]]); expect(last()).toBe('sky-over-clouds');
      expect(scene.customRenderTargets[0]!.renderList!.map(m => m.name)).toEqual(['sky-clouds']); expect(extra()).toEqual(['sky-clouds', 'sky-over-clouds']);
      expect(atmosphere.dome.clouds).toBe(scene.customRenderTargets[0]); expect(atmosphere.dome.view).toEqual({ width: 2560, height: 1440 });
    }
    // Adaptive detail changes must keep both compatible passes, including the cloud
    // producer, its composite mesh and the far background layer.
    const [cloudPass, farPass] = scene.customRenderTargets;
    const cloudMesh=mesh('sky-clouds'),composite=mesh('sky-over-clouds'),farList=farPass!.renderList;
    const background=scene.layers.find(l=>l.name==='far-view-background');
    atmosphere.setQuality({...QUALITY.Extreme,viewDistance:2400,trees:400,farTerrainStep:3});
    expect(scene.customRenderTargets[0]).toBe(cloudPass);expect(scene.customRenderTargets[1]).toBe(farPass);
    expect(mesh('sky-clouds')).toBe(cloudMesh);expect(mesh('sky-over-clouds')).toBe(composite);
    expect(farPass!.renderList).toBe(farList);expect(scene.layers.find(l=>l.name==='far-view-background')).toBe(background);
    // Until their shader is there, the picture holds no cloud: no light, and all of the sky shows through.
    expect(scene.customRenderTargets[0]!.clearColor.asArray()).toEqual([0, 0, 0, 1]);
    // A mirror looks the other way, where these clouds are not: it draws the sky with its own.
    for (const name of extra()) { expect(mesh(name).metadata).toMatchObject({ notInMirrors: true }); expect(mesh(name).layerMask).toBe(FAR_LAYER); expect(mesh(name).scaling.x).toBe(150000); }
    expect(atmosphere.sky.isEnabled()).toBe(true); expect(atmosphere.sky.material).toBe(atmosphere.dome.material);
    screen = [800, 400]; scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(pictures()).toEqual([['sky-clouds', 400, 200], ['far-view', 800, 400]]); expect(atmosphere.dome.view).toEqual({ width: 800, height: 400 });
    // The drive starts once every mesh there is can be drawn: one left over without its picture would keep it waiting for ever.
    // A far view smaller than the screen draws its clouds itself, and so does a graphics card that cannot hold real light.
    const alone = (level: typeof QUALITY.High) => { atmosphere.setQuality(level); expect(pictures().map(p => p[0])).toEqual(['far-view']); expect(last()).toBe(atmosphere.sky.name); expect(extra()).toEqual([]); expect(atmosphere.dome.clouds).toBeNull(); };
    alone(QUALITY.Low); alone(QUALITY.Medium); engine.getCaps().textureHalfFloatRender = false; alone(QUALITY.High);
    atmosphere.setQuality(QUALITY.Minimum); expect(scene.customRenderTargets).toHaveLength(0);
  });
  it('draws the sky (clouds and sun with it) in the far view only when the quality level has one', () => {
    const { scene, atmosphere } = fixture();
    atmosphere.setQuality(QUALITY.High);
    expect(atmosphere.farEnabled).toBe(true);
    // Drawn smaller than the screen, so its ridges are smoothed where the graphics card can.
    atmosphere.setQuality(QUALITY.Low); expect(scene.customRenderTargets.at(-1)!.samples).toBe(1);
    scene.getEngine().getCaps().maxMSAASamples = 8; atmosphere.setQuality(QUALITY.Low); expect(scene.customRenderTargets.at(-1)!.samples).toBe(4);
    scene.getEngine().getCaps().maxMSAASamples = 1; atmosphere.setQuality(QUALITY.High);
    expect(scene.customRenderTargets).toHaveLength(1);
    expect(atmosphere.sky.layerMask).toBe(FAR_LAYER);
    // A predicate would refill the list, and re-check every shader in the scene, on every frame.
    expect(scene.customRenderTargets[0]!.renderListPredicate).toBeFalsy();
    const listed = scene.customRenderTargets[0]!.renderList!.map(m => m.name); // names: a failed toEqual on meshes prints the whole scene
    // Last, so the clouds are only worked out where no land hides them.
    expect(listed.at(-1)).toBe(atmosphere.sky.name);
    expect(listed).toHaveLength(new Set(scene.customRenderTargets[0]!.renderList).size);
    atmosphere.setQuality(QUALITY.Minimum);
    expect(atmosphere.farEnabled).toBe(false);
    expect(atmosphere.sky.layerMask).toBe(NEAR_LAYERS);
  });
  it('leaves the clouds where they are when the floating origin moves, and drifts them evenly past it', () => {
    const { scene, atmosphere } = fixture(), world = scene.getTransformNodeByName('world')!, camera = new FreeCamera('near', Vector3.Zero(), scene);
    scene.activeCamera = camera; atmosphere.setQuality(QUALITY.High);
    const drawn: number[][] = [], stand = { updateFloat4: (name: string, x: number, z: number) => { if (name === 'skyPlace') drawn.push([x, z]); }, updateFloat3: () => {}, updateFloat2: () => {}, updateFloat: () => {}, setTexture: () => {} };
    // 6 km east at 100 m a step; every 2 km the origin moves by a whole number of 256 m, as TransCanadaGame.step does.
    let origin = 0;
    for (let x = 0; x <= 6000; x += 100) {
      if (x - origin > 2048) { origin += Math.round((x - origin) / 256) * 256; world.position.x = -origin; }
      camera.position.x = x - origin; camera.computeWorldMatrix();
      atmosphere.update({ sun: sunAt(50), overcast: 0, fog: 0, rain: 0, timeS: 10, season: 'summer', focus: { x, z: 0 } });
      scene.onBeforeRenderObservable.notifyObservers(scene); (Reflect.get(atmosphere, 'dome') as { bind(to: unknown): void }).bind(stand);
    }
    expect(origin).toBeGreaterThan(4000); expect(drawn).toHaveLength(61);
    for (let i = 1; i < drawn.length; i++) { expect(drawn[i]![0]! - drawn[i - 1]![0]!, `step ${i}`).toBeCloseTo(100, 6); expect(drawn[i]![1]).toBeCloseTo(drawn[0]![1]!, 6); }
  });
  it('moves the reflections with the sun in the texture already in use, a slice a frame', () => {
    // NullEngine has no raw cube textures: this one stands in for the texture made when the quality level was set.
    const { atmosphere } = fixture(), sky = { overcast: 0, fog: 0, rain: 0, timeS: 0, season: 'summer' as const }; let faces: Uint16Array[][] = [];
    Reflect.set(atmosphere, 'environmentTexture', { getInternalTexture: () => ({}), getSize: () => ({ width: 32, height: 32 }), update: (data: Uint16Array[]) => { faces = [...faces, data]; } });
    const moveTo = (x: number, y: number) => { atmosphere.update({ sun: { x, y, z: .3 }, ...sky }); const had = faces.length; let frames = 0; while (faces.length === had && frames < 100) { expect(atmosphere.environment(32)).toBeNull(); frames++; } return frames; };
    expect(moveTo(.3, .9)).toBeGreaterThan(6); expect(moveTo(.95, -.1)).toBeGreaterThan(6); expect(faces).toHaveLength(2);
    const light = (data: Uint16Array[]) => data[2]!.reduce((sum, value) => sum + value, 0); expect(light(faces[0]!)).toBeGreaterThan(light(faces[1]!));
    // The sun stands still: nothing more to do.
    for (let i = 0; i < 40; i++) expect(atmosphere.environment(32)).toBeNull(); expect(faces).toHaveLength(2);
  });
  it('keeps the sky dome behind the world at Minimum, where it is drawn in the near view', () => {
    const { scene, atmosphere } = fixture(), camera = new FreeCamera('near', new Vector3(5, 2, 1), scene);
    camera.maxZ = QUALITY.Minimum.viewDistance * 1.1; scene.activeCamera = camera;
    atmosphere.setQuality(QUALITY.Minimum); scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(atmosphere.sky.scaling.x).toBeGreaterThan(QUALITY.Minimum.viewDistance); expect(atmosphere.sky.scaling.x).toBeLessThan(camera.maxZ);
  });
  it('G16 measures unchanged light once while still moving clouds and updating land every frame', () => {
    const { atmosphere } = fixture(), sun = sunAt(45);
    const state = { sun, overcast: .25, rain: .2, fog: .05, timeS: 0, season: 'summer' as const, snow: 0, focus: { x: 0, z: 0 } };
    const measured = vi.spyOn(skyModel, 'horizonHaze'), land = vi.spyOn(atmosphere.farTerrain, 'update'), clouds = vi.spyOn(atmosphere.dome, 'update');
    try {
      for (let frame = 0; frame < 60; frame++) {
        state.focus.x = frame; state.timeS = frame / 60;
        atmosphere.update({ ...state, sun: { ...sun } });
      }
      expect(measured).toHaveBeenCalledTimes(1);
      expect(land).toHaveBeenCalledTimes(60); expect(clouds).toHaveBeenCalledTimes(60);
      expect(clouds.mock.lastCall![0]).toMatchObject({ x: 59, timeS: 59 / 60 });
      // Small changes affect the light even when they don't yet trigger a texture update.
      const change = (patch: Partial<typeof state>) => { Object.assign(state, patch); atmosphere.update(state); };
      change({ overcast: .251 }); change({ rain: .201 }); change({ fog: .051 }); change({ snow: .65 });
      expect(measured).toHaveBeenCalledTimes(5);
      change({ snow: .5 }); expect(measured).toHaveBeenCalledTimes(5);
      change({ snow: .39 }); Object.assign(sun, sunAt(45.01)); change({});
      expect(measured).toHaveBeenCalledTimes(7);
      expect(atmosphere.sunColour).toEqual(sunLight(sun, 1 + state.fog * 2 + state.rain, state.overcast).colour);
    } finally { measured.mockRestore(); land.mockRestore(); clouds.mockRestore(); }
  });
  it('follows the sun and the weather', () => {
    const { atmosphere } = fixture();
    atmosphere.setQuality(QUALITY.Medium);
    atmosphere.update({ sun: sunAt(50), overcast: 0, fog: 0, rain: 0, timeS: 10, season: 'summer' });
    const clear = { haze: [...atmosphere.haze], density: atmosphere.hazeDensity, sun: atmosphere.sunIntensity };
    atmosphere.update({ sun: sunAt(50), overcast: 1, fog: 0.6, rain: 0.8, timeS: 20, season: 'summer' });
    expect(atmosphere.hazeDensity).toBeGreaterThan(clear.density * 5);
    expect(atmosphere.sunIntensity).toBeLessThan(clear.sun);
    // Under a closed sky no sun is left to throw a shadow.
    expect(Math.max(...atmosphere.sunLight)).toBeLessThan(0.02);
    atmosphere.update({ sun: sunAt(3), overcast: 0, fog: 0, rain: 0, timeS: 30, season: 'summer' });
    expect(atmosphere.sunColour[2]).toBeLessThan(0.3);
  });
});

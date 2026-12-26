import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { airMass, daylight, horizonHaze, skyRadiance, sunLight, toDisplay } from '../src/render/sky-model';
import { FarTerrain, farClimate, farGroundColour, farHeightAt, heightOffset, MEASURED_ROAD_M, nearRoadIndex, occluderClearM, sampleLine, tilesNear, type FarGrid } from '../src/render/far-terrain';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { Atmosphere, FAR_LAYER, NEAR_LAYERS, skyTurn } from '../src/render/atmosphere';
import { QUALITY } from '../src/render/quality';
import { RACE_SECTIONS } from '../src/race/legs';
import { raceDriveFrame } from '../src/world/drive-frame';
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
    const hashes = JSON.parse(readFileSync('tools/far-terrain/tile-hashes.json', 'utf8')) as Record<string, string>;
    expect(FAR_TERRAIN_TILES.tiles.length).toBeGreaterThan(500);
    expect(Object.keys(hashes)).toHaveLength(FAR_TERRAIN_TILES.tiles.length);
    for (const t of FAR_TERRAIN_TILES.tiles) {
      const bytes = readFileSync('public' + t.url), name = t.url.split('/').at(-1)!;
      expect(bytes.length).toBe(t.bytes);
      expect(t.columns * t.rows * 2).toBe(bytes.length);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hashes[name]);
      expect(name).toContain(`w-${hashes[name]!.slice(0, 12)}.bin`);
    }
    expect(FAR_TERRAIN_TILES.attribution).toMatch(/Open Government Licence/);
  }, 120_000);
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
  it('keeps the exact numbers of the land seen from the road to Banff', () => {
    // The offset is measured at steps of a 400th of the road as it was, to the last digit.
    expect(MEASURED_ROAD_M).toBe(RACE_SECTIONS.find(s => s.leg.id === 'golden-banff')!.endM);
  });
  it('colours sea, valley fields, forest, rock and snow from height and slope', () => {
    const sum = (c: number[]) => c[0]! + c[1]! + c[2]!;
    const sea = farGroundColour(0, 0, 0.5), field = farGroundColour(20, 0.01, 0.5), forest = farGroundColour(700, 0.2, 0.3), rock = farGroundColour(1800, 0.3, 0.5), snow = farGroundColour(2800, 0.1, 0.5), winterHill = farGroundColour(900, 0.1, 0.5, 'winter');
    expect(sea[2]).toBeGreaterThan(sea[0]); expect(forest[1]).toBeGreaterThan(forest[0]); expect(sum(rock)).toBeGreaterThan(sum(forest));
    expect(sum(snow)).toBeGreaterThan(2); expect(sum(winterHill)).toBeGreaterThan(2); expect(sum(field)).toBeGreaterThan(sum(forest));
    // Cliffs too steep to hold snow stay rock.
    expect(sum(farGroundColour(2800, 0.9, 0.5))).toBeLessThan(1);
    // The dry interior near Kamloops is tan grassland, not rainforest; snow sits higher in the Rockies.
    const kamloops = farGroundColour(500, 0.03, 0.5, 'summer', -120.3), coastLow = farGroundColour(500, 0.03, 0.5, 'summer', -123);
    expect(kamloops[0]).toBeGreaterThan(kamloops[1]! * 1.05); expect(coastLow[1]).toBeGreaterThan(coastLow[0]);
    expect(sum(farGroundColour(2200, 0.1, 0.5, 'summer', -116.2))).toBeLessThan(1.5);
    expect(farClimate(-120.3).dry).toBeGreaterThan(0.9); expect(farClimate(-116.2).rockies).toBeGreaterThan(0.9); expect(farClimate(-123).coast).toBeGreaterThan(0.9); expect(farClimate(-118.5).wet).toBeGreaterThan(0.9);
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
  function build(step: number, id = 'valley') {
    const engine = new NullEngine(), context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), v = valley(id), far = new FarTerrain(scene, new TransformNode('world', scene), v.route, FAR_LAYER, NEAR_LAYERS);
    const inner = far as unknown as { builtFrame: unknown; offset: number; buildTile(i: unknown, g: FarGrid, s: number, season: string): Generator };
    inner.builtFrame = v.frame; inner.offset = 0; const job = inner.buildTile(v.info, v.grid, step, 'summer'); while (!job.next().done);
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
  it('rounds the points of the tiles west of Banff before it uses them, as it always did', () => {
    const b = build(2), uvs = b.far.meshes[0]!.getVerticesData('uv')!;
    expect(b.positions.length).toBeGreaterThan(9000);
    for (let i = 0; i < uvs.length / 2; i++) if (Math.fround(uvs[i * 2]!) !== Math.fround(Math.fround(b.positions[i * 3]!) / 1500)) throw new Error(`point ${i} was not rounded first`);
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
    const context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), frame = new LocalFrame({ lat: 49.37, lon: -123.27, height: 0 });
    const route = { id: 'fixture', length: 1000, frame, sample: (c: number) => ({ x: 0, y: 0, z: c, lat: 49.37, lon: -123.27 }) } as unknown as WorldRoute;
    const atmosphere = new Atmosphere(scene, new TransformNode('world', scene), route);
    fixtures.push({ scene, engine, atmosphere });
    return { scene, atmosphere };
  }
  it('draws sky, clouds and sun in the far view only when the quality level has one', () => {
    const { scene, atmosphere } = fixture();
    atmosphere.setQuality(QUALITY.High);
    expect(atmosphere.farEnabled).toBe(true);
    expect(scene.customRenderTargets).toHaveLength(1);
    for (const m of [atmosphere.sky, atmosphere.clouds, atmosphere.sun]) expect(m.layerMask).toBe(FAR_LAYER);
    // A predicate would refill the list, and re-check every shader in the scene, on every frame.
    expect(scene.customRenderTargets[0]!.renderListPredicate).toBeFalsy();
    const listed = scene.customRenderTargets[0]!.renderList!.map(m => m.name); // names: a failed toEqual on meshes prints the whole scene
    for (const m of [atmosphere.sky, atmosphere.clouds, atmosphere.sun]) expect(listed).toContain(m.name);
    expect(listed).toHaveLength(new Set(scene.customRenderTargets[0]!.renderList).size);
    atmosphere.setQuality(QUALITY.Minimum);
    expect(atmosphere.farEnabled).toBe(false);
    expect(atmosphere.sky.layerMask).toBe(NEAR_LAYERS);
    expect(atmosphere.clouds.isEnabled()).toBe(false);
  });
  it('keeps the sky dome behind the world at Minimum, where it is drawn in the near view', () => {
    const { scene, atmosphere } = fixture(), camera = new FreeCamera('near', new Vector3(5, 2, 1), scene);
    camera.maxZ = QUALITY.Minimum.viewDistance * 1.25; scene.activeCamera = camera;
    atmosphere.setQuality(QUALITY.Minimum); scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(atmosphere.sky.scaling.x).toBeGreaterThan(QUALITY.Minimum.viewDistance); expect(atmosphere.sky.scaling.x).toBeLessThan(camera.maxZ);
  });
  it('turns reflections and the drift of the clouds with the frame, and leaves the road to Banff alone', () => {
    const frame = raceDriveFrame(), at = (lat: number, lon: number) => { const q = frame.verticalAt(frame.toLocal({ lat, lon, height: 0 })).rotation; return new Quaternion(q.x, q.y, q.z, q.w); };
    for (const [lat, lon] of [[49.37, -123.27], [49.38, -121.44], [50.68, -120.34], [51, -118.2], [51.18, -115.57]] as const) expect(skyTurn(at(lat, lon)).asArray()).toEqual([0, 0, 0, 1]);
    const { scene, atmosphere } = fixture(), camera = new FreeCamera('near', new Vector3(0, 2, 0), scene), engine = scene.getEngine(), pei = at(46.25, -63.7); scene.activeCamera = camera;
    // The NullEngine makes no raw cube textures; the reflections' own texture is only a holder here.
    engine.createRawCubeTexture = () => new InternalTexture(engine, InternalTextureSource.CubeRaw);
    atmosphere.setQuality(QUALITY.Minimum); atmosphere.setOrientation(at(51.18, -115.57));
    atmosphere.update({ sun: sunAt(35), overcast: 0, fog: 0, rain: 0, timeS: 0, season: 'summer' });
    const cube = atmosphere.environment(8)!; expect(cube.getReflectionTextureMatrix().isIdentity()).toBe(true);
    // True north has turned about 42 degrees at the Atlantic: the sun has to stand in the reflections where it stands in the sky.
    const local = new Vector3(sunAt(35).x, sunAt(35).y, 0), sunward = local.applyRotationQuaternion(pei); expect(Vector3.Distance(local, sunward)).toBeGreaterThan(.5);
    atmosphere.setOrientation(pei);
    expect(Vector3.Distance(Vector3.TransformNormal(sunward, cube.getReflectionTextureMatrix()), local)).toBeLessThan(1e-6);
    expect(Vector3.Distance(Vector3.TransformNormal(sunward, atmosphere.environment(8, true)!.getReflectionTextureMatrix()), local)).toBeLessThan(1e-6);
    // Driving true east moves the cloud pattern east only.
    const offset = () => { scene.onBeforeRenderObservable.notifyObservers(scene); const t = scene.getTextureByName('cloud-cover') as unknown as { uOffset: number; vOffset: number }; return [t.uOffset, t.vOffset] as const; };
    const from = offset(); camera.position.addInPlace(Vector3.Right().applyRotationQuaternion(pei).scale(1000)); camera.computeWorldMatrix(); const to = offset();
    expect(to[0] - from[0]).toBeCloseTo(1000 / (90000 / 7), 6); expect(to[1] - from[1]).toBeCloseTo(0, 6);
  });
  it('follows the sun and the weather', () => {
    const { atmosphere } = fixture();
    atmosphere.setQuality(QUALITY.Medium);
    atmosphere.update({ sun: sunAt(50), overcast: 0, fog: 0, rain: 0, timeS: 10, season: 'summer' });
    const clear = { haze: [...atmosphere.haze], density: atmosphere.hazeDensity, sun: atmosphere.sunIntensity };
    atmosphere.update({ sun: sunAt(50), overcast: 1, fog: 0.6, rain: 0.8, timeS: 20, season: 'summer' });
    expect(atmosphere.hazeDensity).toBeGreaterThan(clear.density * 5);
    expect(atmosphere.sunIntensity).toBeLessThan(clear.sun);
    expect(atmosphere.sun.isEnabled()).toBe(false);
    atmosphere.update({ sun: sunAt(3), overcast: 0, fog: 0, rain: 0, timeS: 30, season: 'summer' });
    expect(atmosphere.sunColour[2]).toBeLessThan(0.3);
  });
});

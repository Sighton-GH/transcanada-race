import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { airMass, daylight, horizonHaze, skyRadiance, sunLight, toDisplay } from '../src/render/sky-model';
import { farClimate, farGroundColour, farHeightAt, heightOffset, occluderClearM, tilesNear, type FarGrid } from '../src/render/far-terrain';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { Atmosphere, FAR_LAYER, NEAR_LAYERS } from '../src/render/atmosphere';
import { QUALITY } from '../src/render/quality';
import { LocalFrame } from '../src/world/geodesy';
import type { WorldRoute } from '../src/world/route';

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
    atmosphere.setQuality(QUALITY.Minimum);
    expect(atmosphere.farEnabled).toBe(false);
    expect(atmosphere.sky.layerMask).toBe(NEAR_LAYERS);
    expect(atmosphere.clouds.isEnabled()).toBe(false);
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

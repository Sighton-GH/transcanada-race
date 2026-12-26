import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { packagedProblems, keptTiles } from '../scripts/far-terrain.mjs';
import { FAR_LAYER, NEAR_LAYERS } from '../src/render/atmosphere';
import { eastClimate } from '../src/render/far-climate';
import { decodeFarTile, FarTerrain, farGroundColour, farHeightAt, nearRoadIndex, occluderClearM, roadOutline, roadStretchNear, tileDistanceKm, tilesNear, type FarGrid, type FarSeason, type FarTileInfo } from '../src/render/far-terrain';
import { farOffset } from '../src/render/far-tiles';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { RACE_LEGS } from '../src/race/legs';
import { LocalFrame } from '../src/world/geodesy';
import type { WorldRoute } from '../src/world/route';

interface RouteFile { points: { lat: number; lon: number; height: number; chainage: number }[]; corridor?: { groundReachM: number } }
const legRoute = (world: string): RouteFile => { const manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8')); return JSON.parse(readFileSync(`${world}/${manifest.route.url.slice('/world/'.length)}`, 'utf8')); };
const worlds = new Map((JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')).legs as { id: string; world: string }[]).map(leg => [leg.id, leg.world]));
const grids = new Map<string, FarGrid>();
const load = (t: FarTileInfo): FarGrid => { let g = grids.get(t.url); if (!g) { const b = readFileSync('public' + t.url); g = decodeFarTile(t, new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); grids.set(t.url, g); } return g; };
const tileAt = (lat: number, lon: number) => tilesNear(lat, lon, 0)[0]!;
const heightAt = (lat: number, lon: number) => farHeightAt(load(tileAt(lat, lon)), lat, lon);
const wetAt = (lat: number, lon: number) => { const g = load(tileAt(lat, lon)); return g.water?.[Math.round((lat - g.south) / g.dLat) * g.columns + Math.round((lon - g.west) / g.dLon)] === 1; };
const sum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;

describe('far terrain across the country', () => {
  it('is complete along every section, with the tiles of the road to Banff as they were', () => {
    expect(packagedProblems()).toEqual([]);
    expect(keptTiles().size).toBe(100);
  }, 60_000);

  it('stands at the height of the road in every section', () => {
    for (const leg of RACE_LEGS.slice(7)) {
      const { points } = legRoute(worlds.get(leg.id)!), off: number[] = [];
      for (let i = 0; i < points.length; i += 25) {
        const p = points[i]!, t = tileAt(p.lat, p.lon), g = load(t), h = farHeightAt(g, p.lat, p.lon)!;
        off.push(h + farOffset(t.geoid, () => -14, (p.lon - g.west) / FAR_TERRAIN_TILES.tileLon, (p.lat - g.south) / FAR_TERRAIN_TILES.tileLat) - p.height);
        // Every place the car reaches has land all round it, out to where the haze takes over.
        if (i % 1000 === 0) for (const [dLat, dLon] of [[.6, 0], [-.6, 0], [0, .9], [0, -.9]] as const) expect(FAR_TERRAIN_TILES.tiles.some(q => tileDistanceKm(q, p.lat + dLat, p.lon + dLon) === 0), `${leg.id} ${p.lat} ${p.lon}`).toBe(true);
      }
      off.sort((a, b) => a - b);
      // On a valley floor in the mountains the coarse cells take in the slopes beside the road, so the land there reads higher (as west of Banff).
      expect(Math.abs(off[off.length >> 1]!), leg.id).toBeLessThan(leg.region === 'Rocky Mountains' ? 6 : 4);
    }
  }, 60_000);

  it('eases from the offset measured west of Banff to the geoid without a step between tiles', () => {
    const measured = () => -18.4, byBox = new Map(FAR_TERRAIN_TILES.tiles.map(t => [`${t.south},${t.west}`, t]));
    for (const t of FAR_TERRAIN_TILES.tiles) {
      expect(!!t.geoid, t.url).toBe(t.west >= -115.5);
      const east = byBox.get(`${t.south},${t.west + FAR_TERRAIN_TILES.tileLon}`), north = byBox.get(`${t.south + FAR_TERRAIN_TILES.tileLat},${t.west}`);
      for (const f of [0, .3, 1]) {
        if (east) expect(farOffset(t.geoid, measured, 1, f)).toBeCloseTo(farOffset(east.geoid, measured, 0, f), 6);
        if (north) expect(farOffset(t.geoid, measured, f, 1)).toBeCloseTo(farOffset(north.geoid, measured, f, 0), 6);
      }
    }
  });

  it('shows the great lakes, the St. Lawrence and the sea as level water, and plains as land', () => {
    const water: Record<string, readonly [number, number, number]> = {
      'Old Wives Lake': [50.1, -106.0, 665], 'Lake Manitoba': [50.4, -98.4, 248], 'Lake of the Woods': [49.2, -94.9, 320], 'Lake Superior': [48.1, -88.9, 183], 'Lake Nipigon': [49.8, -88.5, 259],
      'Lake Nipissing': [46.25, -79.8, 196], 'Lac Saint-Louis': [45.4, -73.8, 22], 'Lac Saint-Pierre': [46.2, -72.85, 6], 'St. Lawrence estuary': [47.9, -69.75, 3], 'Grand Lake': [45.95, -66.05, 2], 'Northumberland Strait': [46.2, -63.75, 0],
    };
    for (const [name, [lat, lon, level]] of Object.entries(water)) { expect(wetAt(lat, lon), name).toBe(true); expect(Math.abs(heightAt(lat, lon)! - level), name).toBeLessThan(2); }
    // Glacial lake beds are level too, but they are fields: the Regina plain, the Red River valley, Portage.
    for (const [lat, lon] of [[50.1, -104.42], [49.7, -97.4], [49.97, -98.3], [45.8, -72.9], [49.24, -81.55]] as const) expect(wetAt(lat, lon), `${lat} ${lon}`).toBe(false);
    // No kept tile carries a mask: the road to Banff is drawn as before.
    for (const t of FAR_TERRAIN_TILES.tiles.slice(0, 100)) expect(load(t).water).toBeUndefined();
    for (const look of ['summer', 'winter', 'christmas'] as const) expect(farGroundColour(259, .001, .5, look, -88.5, true)).toEqual(farGroundColour(0, 0, .5));
  });

  it('gives each region its own land, all of it east of the mountains', () => {
    for (let lon = -124; lon <= -115; lon += .25) expect(eastClimate(lon)).toEqual({ east: 0, prairie: 0, shield: 0, lowland: 0, maritime: 0 });
    for (let lon = -114.9; lon <= -62; lon += .1) { const k = eastClimate(lon); expect(k.prairie + k.shield + k.lowland + k.maritime).toBeCloseTo(k.east, 9); }
    for (const [lon, band] of [[-104.6, 'prairie'], [-88.2, 'shield'], [-73.5, 'lowland'], [-66.6, 'maritime']] as const) expect(eastClimate(lon)[band]).toBeGreaterThan(.95);
    const mean = (height: number, slope: number, lon: number, look: FarSeason = 'summer') => { const c = [0, 0, 0]; for (let v = .2; v <= .81; v += .05) farGroundColour(height, slope, v, look, lon).forEach((x, i) => { c[i]! += x / 13; }); return c; };
    const wheat = mean(600, .002, -105.5), shield = mean(400, .01, -91), fields = mean(40, .002, -72.5), hills = mean(500, .02, -72.5), island = mean(30, .002, -63.8), woods = mean(300, .01, -67);
    // Grain is golden, the Shield is dark forest, the St. Lawrence plain is farmed and its hills are wooded.
    expect(wheat[0]).toBeGreaterThan(wheat[1]!); expect(shield[1]).toBeGreaterThan(shield[0]!);
    expect(sum(wheat)).toBeGreaterThan(sum(shield) * 1.7); expect(sum(fields)).toBeGreaterThan(sum(hills) * 1.4); expect(sum(island)).toBeGreaterThan(sum(woods) * 1.2);
    // Nothing on the plains is above a tree line or in summer snow, as the Rockies' rules would have it.
    expect(sum(mean(1050, .002, -113.5))).toBeLessThan(1);
    for (const lon of [-105, -90, -73, -66, -64]) {
      expect(sum(mean(200, .005, lon, 'winter')), String(lon)).toBeGreaterThan(sum(mean(200, .005, lon)) * 1.5);
      expect(sum(mean(200, .005, lon, 'christmas'))).toBeGreaterThan(sum(mean(200, .005, lon, 'winter')));
    }
    // Colours change with the place, never at a line on the map.
    for (const [height, slope] of [[60, .003], [250, .02], [900, .05], [1500, .15]] as const) for (let lon = -118; lon < -62; lon += .02) {
      const a = farGroundColour(height, slope, .45, 'summer', lon), b = farGroundColour(height, slope, .45, 'summer', lon + .02);
      for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - b[i]!), `${height} ${lon}`).toBeLessThan(.02);
    }
  });

  it('keeps clear of the ground each section draws', () => {
    for (const leg of RACE_LEGS) {
      const reach = legRoute(worlds.get(leg.id)!).corridor?.groundReachM; if (reach === undefined) continue;
      expect(occluderClearM(leg.routeId), leg.id).toBeGreaterThan(reach); expect(occluderClearM(leg.routeId), leg.id).toBeLessThan(reach + 400);
    }
    expect(['hwy1-hope-cache-creek-dev-v1', 'hwy1-cache-creek-kamloops-dev-v1', 'nrn-bc-hope-offline-v1'].map(occluderClearM)).toEqual([600, 600, 600]);
  }, 60_000);
});

describe('far terrain beside a long road', () => {
  /** A road of 5,844 km that leaves the first tiles far behind. */
  const long = (calls: { n: number }) => ({ id: 'far-long', length: 5_844_000, sample: (c: number) => { calls.n++; return { x: c * .8, y: 100, z: Math.sin(c / 90_000) * 40_000 }; } }) as unknown as WorldRoute;
  it('reads only the stretch of the road that passes a tile, and finds the same road there', () => {
    const calls = { n: 0 }, route = long(calls), outline = roadOutline(route);
    expect(calls.n).toBeLessThan(3_100);
    const x = 3_200_000, z = 10_000, reach = 48_000, full = nearRoadIndex(route); calls.n = 0;
    const near = nearRoadIndex(route, roadStretchNear(outline, x, z, reach));
    expect(calls.n).toBeLessThan(2_000);
    for (let dx = -40_000; dx <= 40_000; dx += 370) for (const dz of [-900, -300, 0, 250, 700]) {
      const at = x + dx, road = Math.sin(at / .8 / 90_000) * 40_000;
      if (Math.hypot(dx, road + dz - z) < reach - 5_400) expect(near(at, road + dz)).toEqual(full(at, road + dz));
    }
  });

  const open: { far: FarTerrain; engine: NullEngine }[] = [];
  afterEach(() => { for (const { far, engine } of open.splice(0)) { far.dispose(); engine.dispose(); } });
  function terrain(route: WorldRoute, fetcher: typeof fetch) {
    const engine = new NullEngine(), context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), far = new FarTerrain(scene, new TransformNode('world', scene), route, FAR_LAYER, NEAR_LAYERS, fetcher);
    open.push({ far, engine }); return far;
  }
  const settle = async (far: FarTerrain, focus: { x: number; z: number }) => { for (let i = 0; i < 4000 && !(far.ready && i > 3); i++) { far.update(3, 'summer', focus); await new Promise(done => setTimeout(done, 0)); } };
  it('keeps the far land exact at the far end of a shared frame, thousands of kilometres from its origin', () => {
    const frame = new LocalFrame({ lat: 50.3, lon: -119.45, height: 0 }), dLon = .006, dLat = .004, columns = 126, rows = 126;
    const route = { id: 'far-end', length: 20_000, frame, sample: (c: number) => frame.toLocal({ lat: 47.5, lon: -63.7 + c / 77_000, height: 10 }) } as unknown as WorldRoute; // Away from the tile: beside a road the ground is lowered.
    const far = terrain(route, (async () => ({ ok: false })) as unknown as typeof fetch), inner = far as unknown as { builtFrame: unknown; offset: number; buildTile(i: unknown, g: FarGrid, s: number, season: string): Generator };
    inner.builtFrame = frame; inner.offset = 0;
    const job = inner.buildTile(FAR_TERRAIN_TILES.tiles[0], { west: -64, south: 46, dLon, dLat, columns, rows, heights: new Int16Array(columns * rows).fill(60) }, 3, 'summer'); while (!job.next().done);
    const mesh = far.meshes[0]!, positions = mesh.getVerticesData('position')!; let worst = 0;
    for (let i = 0; i < positions.length; i += 111) { // Every point lies 2 m under its place in the grid.
      const g = frame.toGlobal({ x: Math.fround(positions[i]!) + mesh.position.x, y: Math.fround(positions[i + 1]!) + mesh.position.y + 2, z: Math.fround(positions[i + 2]!) + mesh.position.z }), c = (g.lon + 64) / dLon, r = (g.lat - 46) / dLat;
      worst = Math.max(worst, Math.abs(c - Math.round(c)) * dLon * 77_000, Math.abs(r - Math.round(r)) * dLat * 111_200);
    }
    expect(positions.length / 3).toBeGreaterThan(1000); expect(worst).toBeLessThan(.02);
  });
  it('loads only the tiles near the car, stores their points close to themselves and lets them go again', async () => {
    const asked: string[] = [], fetcher = (async (url: string) => { asked.push(url); const b = readFileSync('public' + url); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }) as unknown as typeof fetch;
    const frame = new LocalFrame({ lat: 46, lon: -66, height: 0 }), road = (lon: number) => frame.toLocal({ lat: 46, lon, height: 60 });
    const route = { id: 'far-east', length: 400_000, frame, sample: (c: number) => road(-68.5 + c / 400_000 * 5) } as unknown as WorldRoute;
    const far = terrain(route, fetcher), start = road(-68), end = road(-63.8);
    await settle(far, start);
    const first = asked.length; expect(far.tileCount).toBe(first); expect(first).toBeLessThan(35);
    for (const mesh of far.meshes) {
      expect(Number.isInteger(mesh.position.x / 256) && Number.isInteger(mesh.position.z / 256)).toBe(true);
      const positions = mesh.getVerticesData('position')!; for (let i = 0; i < positions.length; i += 3) expect(Math.hypot(positions[i]!, positions[i + 2]!)).toBeLessThan(60_000);
    }
    await settle(far, end);
    const kept = new Set(far.meshes.map(m => m.name)); expect(far.tileCount).toBeLessThan(35);
    expect([...kept].some(name => name.endsWith('--69'))).toBe(false);
    expect(new Set(asked).size).toBe(asked.length);
    await settle(far, start);
    // Coming back asks for the dropped tiles again: nothing of them was kept in memory.
    expect(asked.length).toBeGreaterThan(new Set(asked).size);
  }, 60_000);
});

/** What the page draws of the joined race road beside its tiles: only what is near the car (src/render/world.ts). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { QUALITY } from '../src/render/quality';
import type { WorldVisual } from '../src/render/world';
import { openRaceWorld, type OpenRaceWorld } from '../src/race/open-race-world';
import { stationsForRoute, type FuelStation } from '../src/world/fuel-stations';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { Minimap } from '../src/ui/minimap';
import { nullScene, nullWorld } from './support/null-scene';
import { raceWorldFetch } from './support/race-world-fetch';

let race: OpenRaceWorld, made: ReturnType<typeof nullScene>, world: WorldVisual, stations: readonly FuelStation[], buildMs = 0;
beforeAll(async () => {
  race = await openRaceWorld(raceWorldFetch()); made = nullScene(); stations = stationsForRoute(race.route.id);
  const began = performance.now(); world = nullWorld(made.scene, race.route, race.terrain, QUALITY.Extreme, 'streamed'); buildMs = performance.now() - began;
}, 120_000);
afterAll(() => { made.restore(); made.engine.dispose(); });
const standing = () => [...world.stationSolids.keys()].sort(), meshes = (id: string) => made.scene.meshes.filter(m => m.name.startsWith(`fuel-station-${id}-`));

describe('the race road around the car', () => {
  it('starts with the launch area and its fuel stops, not with 5,845 km of road', () => {
    expect(world.road.positions.length).toBeLessThan(200_000); expect(buildMs).toBeLessThan(20_000);
    expect(new Set(stations.map(s => s.id)).size).toBe(stations.length); expect(stations.length).toBeGreaterThan(80);
    const start = race.route.sample(0), near = stations.filter(s => { const p = race.route.sample(s.chainageM); return Math.hypot(p.x - start.x, p.z - start.z) < 30_000; }).map(s => s.id).sort();
    expect(near.length).toBeGreaterThan(0); expect(standing()).toEqual(near);
    expect(world.solids.map(s => s.name)).toContain('energy-pedestal'); expect(world.solids.some(s => s.name.startsWith('fuel-station'))).toBe(false);
  });

  it('has every fuel stop stand, lit and solid, before the car can see it, and takes it down behind', () => {
    let most = 0; const seen = new Set<string>();
    for (let m = 0; m <= race.route.length; m += 9000) {
      world.showStationsNear(m); most = Math.max(most, world.stationSolids.size);
      const at = race.route.sample(m);
      for (const s of stations) if (Math.abs(s.chainageM - m) < 12_500) { expect(world.stationSolids.has(s.id), `${s.id} at ${m} m`).toBe(true); seen.add(s.id); }
      for (const id of world.stationSolids.keys()) { const s = stations.find(o => o.id === id)!, p = race.route.sample(s.chainageM); expect(Math.hypot(p.x - at.x, p.z - at.z)).toBeLessThan(36_000); }
    }
    expect(seen.size).toBe(stations.length); expect(most).toBeLessThan(12);
    // What was left behind is gone from the scene, lights and all.
    const alive = made.scene.meshes.filter(m => /fuel-station-/.test(m.name)), ids = [...world.stationSolids.keys()];
    expect(alive.length).toBeGreaterThan(0); for (const mesh of alive) expect(ids.some(id => mesh.name.includes(`fuel-station-${id}-`)), mesh.name).toBe(true);
  });

  it('builds a far stop as exactly as one near the start, and only once', () => {
    const far = stations.filter(s => s.chainageM > 4_900_000)[0]!, p = race.route.sample(far.chainageM);
    expect(world.showStationsNear(far.chainageM)).toBe(true); const count = made.scene.meshes.length;
    expect(world.showStationsNear(far.chainageM + 5)).toBe(false); expect(made.scene.meshes.length).toBe(count);
    const shop = world.stationSolids.get(far.id)!.find(s => s.name.endsWith('-shop'))!, mesh = meshes(far.id).find(m => m.name.endsWith('-shop')) as Mesh;
    expect(Math.hypot(shop.center.x - p.x, shop.center.z - p.z)).toBeLessThan(60); expect(Math.abs(shop.center.y - p.y - ROAD_SURFACE_RISE_M)).toBeLessThan(6);
    // Its parts hang from a place beside it, so that 32-bit numbers hold them.
    expect(Math.hypot(mesh.position.x, mesh.position.z)).toBeLessThan(400);
    expect(made.scene.meshes.filter(m => m.name === `christmas-canopy-lights-fuel-station-${far.id}-canopy-fascia`)).toHaveLength(1);
  });

  it('knows the station of the road under a car anywhere on it', () => {
    for (const m of [40, 943_950, 2_400_000, 5_843_900]) { const p = race.route.sample(m); expect(Math.abs(world.roadChainageAt({ x: p.x, y: p.y + .1, z: p.z }, m + 20)! - m)).toBeLessThan(.6); }
  });

  it('draws the map from the baked line as from the points of the road', () => {
    const drawn = (points: Parameters<Minimap['setRoute']>[0]) => {
      const canvas = { getContext: () => null, width: 1, height: 1 } as unknown as HTMLCanvasElement, map = new Minimap(canvas, { path: () => ({ moveTo() {}, lineTo() {} }) as unknown as Path2D });
      map.setRoute(points, 5_800_000);
      return (map as unknown as { region: { route: { chainage: Float64Array; points: Float32Array; finish: unknown } } }).region.route;
    };
    const line = race.route.line!, a = drawn(line), b = drawn(line.points(race.route.frame));
    expect(a.chainage).toEqual(b.chainage); expect(a.points).toEqual(b.points); expect(a.finish).toEqual(b.finish);
    expect(a.chainage.at(-1)).toBe(race.route.length); expect(a.chainage.length).toBeLessThan(30_000);
  });
});

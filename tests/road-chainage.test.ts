import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, RouteSample, WorldManifest } from '../src/world/route';
import { buildRoadGeometry, buildRoadStrip } from '../src/world/road-surface';
import { buildRoadChainageSampler } from '../src/world/road-chainage';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import type { RouteMetadata } from '../src/race/types';

function loadProductionRoute(): WorldRoute {
  const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
  const data = JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage;
  return new WorldRoute(data);
}

describe('road mesh chainage sampling', () => {
  it('keeps campaign progress continuous through the reproduced opening bend', () => {
    const route = loadProductionRoute();
    const geometry = buildRoadGeometry(route);
    const road = { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) };
    const sample = buildRoadChainageSampler(road, geometry.samples.map(entry => entry.chainage));
    const state = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
    const metadata: RouteMetadata = {
      id: 'opening-bend-fixture', hash: 'opening-bend-fixture-hash',
      lengthM: route.length, availableLengthM: route.length, complete: route.fullRouteComplete,
      progressIsContinuous: true, region: 'Coastal British Columbia',
    };
    const a = route.sample(41.6754), b = route.sample(41.8754);
    const tilt = Math.atan2(Math.sin(a.heading) + Math.sin(b.heading), Math.cos(a.heading) + Math.cos(b.heading));
    const chainages: number[] = [];
    let initialized = false;
    for (let i = 0; i < 300; i++) {
      const x = a.x + Math.cos(tilt) * 1.5 + Math.sin(tilt) * (-6 + i * .07);
      const z = a.z - Math.sin(tilt) * 1.5 + Math.cos(tilt) * (-6 + i * .07);
      const p = route.project(x, z);
      expect(p.distance).toBeLessThanOrEqual(p.sample.width / 2 + 1);
      const chainage = sample({ x, y: p.sample.y + .7, z });
      expect(chainage).toBeDefined();
      chainages.push(chainage!);
      if (!initialized) {
        state.progressM = chainage!;
        state.validatedProgressM = chainage!;
        initialized = true;
      }
      stepCampaign(state, 1 / 120, {
        progressM: chainage!, speedMps: 8.4, distanceDeltaM: .07,
        onRoad: true, damage: 0, energyFraction: 1,
      }, metadata);
    }
    expect(chainages).toHaveLength(300);
    for (let i = 1; i < chainages.length; i++) {
      expect(Math.abs(chainages[i]! - chainages[i - 1]!)).toBeLessThan(.15);
      expect(chainages[i]!).toBeGreaterThan(chainages[i - 1]!);
    }
    expect(state.progressM).toBe(chainages[chainages.length - 1]);
    expect(state.validatedProgressM).toBeGreaterThan(55);
  });

  it('interpolates chainage on a tiny straight strip and rejects wrong height or footprint', () => {
    const station = (chainage: number, z: number): RouteSample => ({
      x: 0, y: 5, z, lat: 49, lon: -123, height: 5, chainage,
      width: 8, sourceId: 'tiny-strip-fixture', structure: 'road', heading: 0, grade: 0,
    });
    const geometry = buildRoadStrip([station(10, 0), station(20, 10)], 0);
    const road = { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) };
    const sample = buildRoadChainageSampler(road, [10, 20]);
    for (const [x, z, expected] of [[0, 5, 15], [3.9, 2.5, 12.5], [-3.9, 7.5, 17.5]] as const) {
      expect(sample({ x, y: 5.7, z })).toBeCloseTo(expected, 8);
    }
    expect(sample({ x: 0, y: 7.5, z: 5 })).toBeUndefined();
    expect(sample({ x: 0, y: 2.8, z: 5 })).toBeUndefined();
    expect(sample({ x: 4.1, y: 5.7, z: 5 })).toBeUndefined();
    expect(sample({ x: 0, y: 5.7, z: 10.1 })).toBeUndefined();
  });
});

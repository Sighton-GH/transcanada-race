import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, RoutePoint, RouteProjection } from '../src/world/route';

interface OracleProjection { chainage: number; lateral: number; distance: number }

function loadRealRoute(): WorldRoute {
  const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as { route: { url: string } };
  const data = JSON.parse(readFileSync('public' + manifest.route.url, 'utf8')) as RoutePackage;
  return new WorldRoute(data);
}

function exhaustiveOracle(points: readonly RoutePoint[], x: number, z: number, previousChainage?: number, searchRadius = 250): OracleProjection {
  let distance = Infinity, best = 0, lateral = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    if (previousChainage !== undefined && (b.chainage < previousChainage - searchRadius || a.chainage > previousChainage + searchRadius)) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / d2));
    const qx = a.x + dx * t, qz = a.z + dz * t, d = Math.hypot(x - qx, z - qz);
    if (d < distance) { distance = d; best = a.chainage + (b.chainage - a.chainage) * t; lateral = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(d2); }
  }
  if (!Number.isFinite(distance)) throw new Error('No nearby canonical route segment');
  return { chainage: best, lateral, distance };
}

function expectMatchesOracle(route: WorldRoute, x: number, z: number, previousChainage?: number, searchRadius = 250): void {
  const expected = exhaustiveOracle(route.points, x, z, previousChainage, searchRadius);
  const actual = route.project(x, z, previousChainage, searchRadius);
  expect(actual.chainage).toBe(expected.chainage);
  expect(actual.lateral).toBe(expected.lateral);
  expect(actual.distance).toBe(expected.distance);
  expect(actual.sample).toEqual(route.sample(expected.chainage));
}

function offsetAt(route: WorldRoute, chainage: number, lateral: number, along = 0): { x: number; z: number } {
  const s = route.sample(chainage);
  const forwardX = Math.sin(s.heading), forwardZ = Math.cos(s.heading);
  const rightX = Math.cos(s.heading), rightZ = -Math.sin(s.heading);
  return { x: s.x + forwardX * along + rightX * lateral, z: s.z + forwardZ * along + rightZ * lateral };
}

function bendChainages(route: WorldRoute, count: number): { chainage: number; turn: number }[] {
  const candidates: { chainage: number; turn: number }[] = [];
  for (let i = 1; i < route.points.length - 1; i++) {
    const chainage = route.points[i]!.chainage;
    if (chainage < 60 || route.length - chainage < 60) continue;
    const before = route.sample(chainage - 30), after = route.sample(chainage + 30);
    const difference = after.heading - before.heading;
    const turn = Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)));
    candidates.push({ chainage, turn });
  }
  candidates.sort((a, b) => b.turn - a.turn);
  const selected: { chainage: number; turn: number }[] = [];
  for (const candidate of candidates) {
    if (selected.every(existing => Math.abs(existing.chainage - candidate.chainage) > 300)) selected.push(candidate);
    if (selected.length === count) break;
  }
  expect(selected.length).toBeGreaterThanOrEqual(3);
  expect(selected[0]!.turn).toBeGreaterThan(0.01);
  return selected;
}

describe('G02/G20/G22 exact route projection search', () => {
  it('matches the exhaustive oracle on off-road positions around several real-route bends', () => {
    const route = loadRealRoute();
    for (const [index, bend] of bendChainages(route, 4).entries()) {
      const chainage = Math.min(route.length - 30, Math.max(30, bend.chainage + (index - 1.5) * 4));
      const sample = route.sample(chainage);
      const lateral = (index % 2 ? -1 : 1) * (sample.width / 2 + 7 + index * 3);
      const position = offsetAt(route, chainage, lateral);
      for (const radius of [18, 60]) expectMatchesOracle(route, position.x, position.z, bend.chainage, radius);
    }
  });

  it('preserves inclusive seam behaviour at exact zero radius on the real route', () => {
    const route = loadRealRoute();
    for (const pointIndex of [101, 354, 606]) {
      const seam = route.points[pointIndex]!;
      expectMatchesOracle(route, seam.x, seam.z, seam.chainage, 0);
      const position = offsetAt(route, seam.chainage, seam.width / 2 + 4);
      expectMatchesOracle(route, position.x, position.z, seam.chainage, 0);
    }
  });

  it('matches the oracle at both route ends and rejects out-of-range windows', () => {
    const route = loadRealRoute();
    const start = route.points[0]!, finish = route.points[route.points.length - 1]!;
    expectMatchesOracle(route, start.x, start.z, 0, 0);
    expectMatchesOracle(route, finish.x, finish.z, route.length, 0);
    expectMatchesOracle(route, start.x, start.z, -8, 12);
    expectMatchesOracle(route, finish.x, finish.z, route.length + 8, 12);
    for (const [x, z, hint, radius] of [[start.x, start.z, -30, 10], [finish.x, finish.z, route.length + 30, 10]] as const) {
      expect(() => route.project(x, z, hint, radius)).toThrow(/nearby canonical route segment/);
      expect(() => exhaustiveOracle(route.points, x, z, hint, radius)).toThrow(/nearby canonical route segment/);
    }
  });

  it('retains exhaustive unhinted scans even when a tight radius argument is present', () => {
    const route = loadRealRoute();
    for (const [index, chainage] of [40, route.length / 2, route.length - 40].entries()) {
      const sample = route.sample(chainage);
      const position = offsetAt(route, chainage, (index % 2 ? -1 : 1) * (sample.width / 2 + 9));
      expectMatchesOracle(route, position.x, position.z);
      expectMatchesOracle(route, position.x, position.z, undefined, 0);
    }
  });

  it('leaps over far road in a wide search near a known place, and gives what a scan of all of it gives', () => {
    const route = loadRealRoute();
    for (let k = 0; k < 160; k++) {
      // On the road, beside it and kilometres off, with the nearest road inside the window, at its edge and outside it.
      const chainage = route.length * ((k * .61803) % 1), away = [0, 14, -60, 400, -1500, 5000][k % 6]!, hint = chainage + [0, 900, -2400, 3100][k % 4]!;
      const position = offsetAt(route, chainage, away, k % 7);
      for (const radius of [1500, 3000]) if (hint - radius < route.length && hint + radius > 0) expectMatchesOracle(route, position.x, position.z, hint, radius);
    }
    // Moved to another place on the globe, the boxes round the road move with it.
    const at = route.sample(route.length / 2); route.rebase({ lat: at.lat, lon: at.lon, height: at.height });
    for (const lateral of [3, -700]) { const p = offsetAt(route, route.length / 2, lateral); expectMatchesOracle(route, p.x, p.z, route.length / 2, 3000); }
  });

  it('rejects nonfinite hints and nonfinite or negative radius when a hint is supplied', () => {
    const route = loadRealRoute();
    const sample = route.sample(route.length / 2);
    for (const hint of [NaN, Infinity, -Infinity]) expect(() => route.project(sample.x, sample.z, hint, 10)).toThrow(/chainage hint/);
    for (const radius of [NaN, Infinity, -Infinity, -0.1]) expect(() => route.project(sample.x, sample.z, sample.chainage, radius)).toThrow(/search radius/);
    expect(() => route.project(sample.x, sample.z, undefined, NaN)).not.toThrow();
  });

  it('bounds indexed point reads for a mid-route 30 metre hinted projection and preserves the result', () => {
    const route = loadRealRoute();
    expect(route.points).toHaveLength(708);
    const chainage = route.length / 2;
    const sample = route.sample(chainage);
    const expected = route.project(sample.x, sample.z, chainage, 15);
    const originalPoints = route.points;
    let indexedReads = 0;
    const instrumentedPoints = new Proxy(originalPoints, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) indexedReads++;
        return Reflect.get(target, property, receiver);
      }
    });
    let actual: RouteProjection | undefined;
    route.points = instrumentedPoints;
    try {
      actual = route.project(sample.x, sample.z, chainage, 15);
    } finally {
      route.points = originalPoints;
    }
    expect(indexedReads).toBeLessThan(80);
    expect(actual).toEqual(expected);
  });
});

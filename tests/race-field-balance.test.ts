import { expect, it } from 'vitest';
import { rivalRoadShape } from '../src/ai/rival-road';
import { createRivals, stepRivals } from '../src/ai/rivals';
import type { RivalState, RouteMetadata } from '../src/race/types';
import { VEHICLES } from '../src/vehicles';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

// Balance (G05, G08, G09): every car in the roster can race the stage. Each is driven by the same
// flawless driver, so what separates them is the car, not the driving: a car that has to stop twice
// as often as the field loses the race in the pits whatever the player does.
const world = loadRaceWorld(raceWorldFetch());
/** A stop is a stop: nothing in the roster should need more than this over the stage. */
const MOST_STOPS = 12;
/** How far the slowest car may fall behind the quickest over the whole stage. */
const MOST_SPREAD = .06;

function routeMetadata(route: { id: string; length: number }, shape: unknown): RouteMetadata {
  return { id: route.id, hash: 'balance', lengthM: route.length, availableLengthM: route.length, complete: true, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: stationsForRoute(route.id).map(station => station.chainageM), curvatureAt: shape as RouteMetadata['curvatureAt'] };
}

function race(rivals: RivalState[], meta: RouteMetadata): { finishS: number | null; status: string; stops: number } {
  for (const rival of rivals) rival.releaseS = 0;
  let t = 0, stops = 0;
  const seen = new Map<string, string>();
  while (t < 40_000 && rivals.some(rival => rival.status !== 'finished' && rival.status !== 'failed')) {
    t += .1; stepRivals(rivals, .1, t, meta, 1, undefined, []);
    for (const rival of rivals) { if (seen.get(rival.id) !== rival.status && rival.status === 'servicing') stops++; seen.set(rival.id, rival.status); }
  }
  const rival = rivals[0]!;
  return { finishS: rival.finishTimeS, status: rival.status, stops };
}

it('every car in the roster can race the stage, and none of them loses it in the pits', async () => {
  const { route } = await world, meta = routeMetadata(route, rivalRoadShape(route)), times: number[] = [];
  for (const def of VEHICLES) {
    const rivals = createRivals([def.id]).slice(0, 1);
    // The same driver in every car: the quickest and steadiest the model allows.
    rivals[0]!.traits = { pace: .999, caution: .05, efficiency: .999, consistency: .999 };
    const result = race(rivals, meta);
    expect(result.status, def.id).toBe('finished');
    expect(result.stops, `${def.id} stops`).toBeLessThanOrEqual(MOST_STOPS);
    times.push(result.finishS!);
  }
  const quickest = Math.min(...times), slowest = Math.max(...times);
  expect((slowest - quickest) / quickest, `spread ${((slowest - quickest) / quickest * 100).toFixed(1)}%`).toBeLessThanOrEqual(MOST_SPREAD);
}, 900_000);

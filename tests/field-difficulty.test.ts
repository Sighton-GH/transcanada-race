import { expect, it } from 'vitest';
import { rivalRoadShape } from '../src/ai/rival-road';
import { createRivals, FIELD_PACE_SCALE, stepRivals } from '../src/ai/rivals';
import type { RivalState, RouteMetadata } from '../src/race/types';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

// Difficulty (07-POLICE-AI): the preset scales the field once, so the race is winnable on Touring and
// stays exactly as it was on Endurance. A maxed driver in the quickest rival's car is the ceiling.
const world = loadRaceWorld(raceWorldFetch());

function metadata(route: { id: string; length: number }, shape: unknown): RouteMetadata {
  return { id: route.id, hash: 'difficulty', lengthM: route.length, availableLengthM: route.length, complete: true, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: stationsForRoute(route.id).map(station => station.chainageM), curvatureAt: shape as RouteMetadata['curvatureAt'] };
}
function race(rivals: RivalState[], meta: RouteMetadata): number {
  for (const rival of rivals) rival.releaseS = 0;
  let t = 0;
  while (t < 40_000 && rivals.some(rival => rival.status !== 'finished' && rival.status !== 'failed')) { t += .1; stepRivals(rivals, .1, t, meta, 1, undefined, []); }
  return rivals[0]!.finishTimeS ?? Infinity;
}
// The quickest identity in the cast, in its own car: the one a player has to beat for the win.
const leader = (scale: number) => createRivals(['boreal-absolut'], scale).reduce((best, rival) => rival.traits.pace > best.traits.pace ? rival : best);
const ceiling = () => { const rival = createRivals(['boreal-absolut'], 1)[0]!; rival.traits = { pace: .999, caution: .05, efficiency: .999, consistency: .999 }; return rival; };

it('the field the preset asks for is the field that races, and Endurance is the old pace', async () => {
  const { route } = await world, meta = metadata(route, rivalRoadShape(route));
  expect(FIELD_PACE_SCALE.relentless).toBe(1);
  expect(FIELD_PACE_SCALE.relaxed).toBeLessThan(FIELD_PACE_SCALE.balanced);
  const best = race([ceiling()], meta);
  const balanced = race([leader(FIELD_PACE_SCALE.balanced!)], meta);
  const relaxed = race([leader(FIELD_PACE_SCALE.relaxed!)], meta);
  const endurance = race([leader(1)], meta);
  // The default preset (Rival) is today's pace, unchanged: its leader sits at the ceiling.
  expect((balanced - best) / best, `balanced ${balanced.toFixed(0)} vs ceiling ${best.toFixed(0)}`).toBeLessThan(.01);
  expect(balanced).toBe(endurance);
  // Touring is the easier option: its leader gives away at least two percent of the stage.
  expect((relaxed - balanced) / balanced, `relaxed ${relaxed.toFixed(0)}`).toBeGreaterThanOrEqual(.025);
}, 900_000);

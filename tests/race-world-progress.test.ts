/* The joined race world reports how many of its packages have arrived, so the loading bar can show the wait for the
 * seven sections' route and terrain (about 6.6 MB) instead of an indeterminate line. */
import { expect, it } from 'vitest';
import { RACE_SECTIONS } from '../src/race/legs';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

it('reports each section as it arrives, once, in order, ending at the count', async () => {
  const seen: Array<[number, number]> = [];
  const world = await loadRaceWorld(raceWorldFetch(), RACE_SECTIONS, undefined, (done, total) => seen.push([done, total]));
  expect(world.sections).toHaveLength(RACE_SECTIONS.length);
  expect(seen).toHaveLength(RACE_SECTIONS.length);
  expect(seen.map(([done]) => done)).toEqual(RACE_SECTIONS.map((_, i) => i + 1));
  expect(seen.every(([, total]) => total === RACE_SECTIONS.length)).toBe(true);
  expect(seen.at(-1)).toEqual([RACE_SECTIONS.length, RACE_SECTIONS.length]);
}, 120_000);

it('still loads when nobody is watching the progress', async () => {
  const world = await loadRaceWorld(raceWorldFetch());
  expect(world.route.length).toBeGreaterThan(900_000);
}, 120_000);

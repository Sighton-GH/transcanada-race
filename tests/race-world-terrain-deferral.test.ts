/* The joined race route needs every section's road before the menu, but a section's bootstrap terrain only grades that
 * section's own tiles, so the sections beyond the first fetch it when their first tile is installed. */
import { expect, it } from 'vitest';
import { PHASE4_OBSERVED_ATTRIBUTION } from '../src/world/generated/phase4-observed-cover';
import { RACE_SECTIONS } from '../src/race/legs';
import { allSectionTerrains, loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

function watched(fetched: string[]): typeof fetch {
  const inner = raceWorldFetch();
  return (input, init) => { fetched.push(String(input)); return inner(input, init); };
}
const terrainUrls = (fetched: string[]) => fetched.filter(url => /\/terrain-[0-9a-f]+\.json$/.test(url));

it('fetches only the first section\'s terrain at the start, and the rest when their first tile needs it', async () => {
  const fetched: string[] = [];
  const race = await loadRaceWorld(watched(fetched));
  expect(race.sections).toHaveLength(RACE_SECTIONS.length);
  expect(race.manifest.attribution).toContain(PHASE4_OBSERVED_ATTRIBUTION);
  expect(terrainUrls(fetched)).toHaveLength(1);
  expect(race.sections[0]!.world.terrain).toBeDefined();
  expect(race.sections.slice(1).every(section => section.world.terrain === undefined)).toBe(true);
  // The joined route itself is complete: every section's road is there.
  expect(race.route.length).toBeGreaterThan(900_000);

  const fourth = race.sections[3]!;
  const grid = await fourth.terrainReady();
  expect(grid.sampleHeight(0, 0)).toBeTypeOf('number');
  expect(fourth.world.terrain).toBe(grid);
  expect(terrainUrls(fetched)).toHaveLength(2);
  // Asked again, the same terrain comes back and nothing more is fetched.
  expect(await fourth.terrainReady()).toBe(grid);
  expect(terrainUrls(fetched)).toHaveLength(2);
}, 120_000);

it('fetches every terrain at once when a caller grades tiles itself', async () => {
  const fetched: string[] = [];
  const race = await loadRaceWorld(watched(fetched));
  await allSectionTerrains(race);
  expect(terrainUrls(fetched)).toHaveLength(RACE_SECTIONS.length);
  expect(race.sections.every(section => section.world.terrain !== undefined)).toBe(true);
}, 120_000);

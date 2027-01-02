/* G16: lazy section terrain must be retryable after a temporary network outage. */
import { expect, it } from 'vitest';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

it('coalesces requests but retries a section after all earlier network attempts failed', async () => {
  const original = raceWorldFetch();
  const network = { path: "", offline: false, calls: 0 };
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (network.path && url === network.path) { network.calls++; if (network.offline) throw new TypeError('Temporary test network outage'); }
    return original(input, init);
  };
  const race = await loadRaceWorld(fetcher), section = race.sections[1]!;
  network.path = section.leg.servedAt + section.world.manifest.terrain!.url.slice('/world/'.length);
  expect(section.world.terrain).toBeUndefined();
  network.offline = true;
  const first = section.terrainReady(), joined = section.terrainReady();
  expect(joined).toBe(first);
  await expect(first).rejects.toThrow(/Temporary test network outage/);
  expect(network.calls).toBe(3);
  expect(section.world.terrain).toBeUndefined();
  network.offline = false;
  const next = section.terrainReady(), concurrent = section.terrainReady();
  expect(concurrent).toBe(next);
  const grid = await next;
  expect(section.world.terrain).toBe(grid);
  expect(network.calls).toBe(4);
  expect(await section.terrainReady()).toBe(grid);
  expect(network.calls).toBe(4);
}, 120_000);

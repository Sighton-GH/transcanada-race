import { expect, it, vi } from 'vitest';
import { lazyRoadsideFor } from '../src/app/world-streaming-pilot';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

it('coalesces requests, bounds outage retries and does not retry a missing package', { timeout: 60_000 }, async () => {
  const race = await loadRaceWorld(raceWorldFetch());
  const section = race.sections[1]!;
  let fail = true, calls = 0, now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const load = lazyRoadsideFor(section.world.route, (input, init) => {
      calls++;
      if (fail) return Promise.reject(new TypeError('offline'));
      return section.fetch(input, init);
    });
    const first = load();
    expect(load()).toBe(first);
    expect(await first).toBeNull();
    expect(calls).toBe(1);
    now = 29_999;
    expect(await load()).toBeNull();
    expect(calls).toBe(1);
    now = 30_000;
    expect(await load()).toBeNull();
    expect(calls).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
    fail = false;
    now = 60_000;
    const recovered = load();
    expect(load()).toBe(recovered);
    expect(await recovered).not.toBeNull();
    now = 600_000;
    expect(load()).toBe(recovered);
    expect(calls).toBe(3);

    let missing = 0;
    const absent = lazyRoadsideFor(section.world.route, async () => {
      missing++;
      return new Response(null, { status: 404 });
    });
    expect(await absent()).toBeNull();
    now += 60_000;
    expect(await absent()).toBeNull();
    expect(missing).toBe(1);

    let corruptRequests = 0;
    const corrupt = lazyRoadsideFor(section.world.route, async (input, init) => {
      corruptRequests++;
      const response = await section.fetch(input, init);
      const bytes = new Uint8Array(await response.arrayBuffer());
      bytes[0] = bytes[0]! ^ 1; // Same size, wrong checksum.
      return new Response(bytes);
    });
    expect(await corrupt()).toBeNull();
    now += 60_000;
    expect(await corrupt()).toBeNull();
    expect(corruptRequests).toBe(1);
  } finally {
    clock.mockRestore();
    warn.mockRestore();
  }
});

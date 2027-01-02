/* A section's OpenStreetMap roadside file (buildings and mapped water beside the road) is scenery: it is fetched the
 * first time a tile of that section needs it, not for all seven sections when the world is installed. */
import { expect, it, vi } from 'vitest';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { RACE_SECTIONS } from '../src/race/legs';
import { loadRaceWorld, type RaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

const ROADSIDE = /\/osm-roadside\//;

const sections = (race: RaceWorld): PilotSection[] => race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
  routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
  grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));

async function install(race: RaceWorld) {
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = { useStreamedSurfaces() {}, installStreamedSurface() { return () => undefined; } } as unknown as Parameters<typeof WorldStreamingPilot.install>[4];
  return WorldStreamingPilot.install(race.route, race.manifest.route.sha256, race.manifest.terrain!.sha256, physics, renderer, new AbortController().signal,
    undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, sections(race));
}

it('continues safe collision when roadside data fails, then fetches again after a restored connection', { timeout: 240_000 }, async () => {
  const fetched: string[] = [], inner = raceWorldFetch();
  let fail = true, offset = 0;
  const secondFolder = RACE_SECTIONS[1]!.leg.servedAt;
  const affected = (url: string) => ROADSIDE.test(url) && url.includes(secondFolder);
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = String(input); if (affected(url)) { fetched.push(url); if (fail) return Promise.reject(new TypeError('temporary offline roadside request')); }
    return inner(input, init);
  };
  const race = await loadRaceWorld(fetch), pilot = await install(race);
  const realNow = performance.now.bind(performance);
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => realNow()+offset);
  try {
    const second = race.sections[1]!;
    const demand = { chainage: second.startM + 500, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 };
    pilot.resetCoverage();
    const fallback = await pilot.prepareCoverage(demand);
    expect(fallback.ready).toBe(true);
    expect(fetched).toHaveLength(1);
    fail = false; offset += 60000;
    // Reload a tile (like returning through this area). The optional outage
    // must not permanently suppress buildings and mapped water for the section.
    pilot.resetCoverage();
    const recovered = await pilot.prepareCoverage(demand);
    expect(recovered.ready).toBe(true);
    expect(fetched).toHaveLength(2);
    pilot.resetCoverage();
    expect((await pilot.prepareCoverage(demand)).ready).toBe(true);
    expect(fetched).toHaveLength(2);
  } finally { clock.mockRestore(); pilot.dispose(); }
});

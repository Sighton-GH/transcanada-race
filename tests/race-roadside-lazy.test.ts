/* A section's OpenStreetMap roadside file (buildings and mapped water beside the road) is scenery: it is fetched the
 * first time a tile of that section needs it, not for all seven sections when the world is installed. */
import { expect, it } from 'vitest';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { RACE_SECTIONS } from '../src/race/legs';
import { loadRaceWorldWithTerrains, type RaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

const ROADSIDE = /\/osm-roadside\//;

/** The world loaded through a fetch that records every URL, with the sections reading through it too. */
async function watchedWorld(fetched: string[]): Promise<RaceWorld> {
  const inner = raceWorldFetch();
  const fetch: typeof globalThis.fetch = (input, init) => { fetched.push(String(input)); return inner(input, init); };
  return loadRaceWorldWithTerrains(fetch);
}
const sections = (race: RaceWorld): PilotSection[] => race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
  routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
  grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));

async function install(race: RaceWorld) {
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = { useStreamedSurfaces() {}, installStreamedSurface() { return () => undefined; } } as unknown as Parameters<typeof WorldStreamingPilot.install>[4];
  return WorldStreamingPilot.install(race.route, race.manifest.route.sha256, race.manifest.terrain!.sha256, physics, renderer, new AbortController().signal,
    undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, sections(race));
}

it('fetches a section\'s roadside file when its first tile needs it, not all seven at install', { timeout: 240_000 }, async () => {
  const fetched: string[] = [];
  const race = await watchedWorld(fetched);
  const pilot = await install(race);
  try {
    // Install prepares the launch tiles, so the first section's file comes with them - and only that one.
    const first = fetched.filter(url => ROADSIDE.test(url));
    expect(first.length).toBe(1);
    expect(first[0]).toContain(RACE_SECTIONS[0]!.leg.servedAt);
    expect(fetched.filter(url => ROADSIDE.test(url))).toEqual(first);

    await pilot.prepareCoverage({ chainage: 200, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
    expect(fetched.filter(url => ROADSIDE.test(url))).toEqual(first);

    // The section next along is only reached when its own tiles are asked for.
    pilot.resetCoverage();
    const second = race.sections[1]!;
    await pilot.prepareCoverage({ chainage: second.startM + 500, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
    const now = fetched.filter(url => ROADSIDE.test(url));
    expect(now.length).toBe(2);
    expect(now[1]).toContain(second.leg.servedAt);
  } finally { pilot.dispose(); }
});

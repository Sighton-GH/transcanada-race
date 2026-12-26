/** Sections of the race road loaded as the drive comes near them (src/app/race-section-store.ts). */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RaceSectionStore } from '../src/app/race-section-store';
import { GAME_UPDATED, SectionUnavailableError } from '../src/app/section-error';
import { RACE_INDEX } from '../src/race/generated/race-index';
import { RACE_SECTIONS } from '../src/race/legs';
import { openRaceRoad, type OpenRoad } from '../src/race/open-race-road';
import { isPassingFailure } from '../src/world/national-streaming';
import { sectionCorridor, sectionData } from '../src/world/section-registry';
import { raceWorldFetch } from './support/race-world-fetch';

const read = raceWorldFetch(), asked: string[] = [];
let road: OpenRoad, nowMs = 0;
const seen: typeof fetch = (input, init) => { asked.push(String(input)); return read(input, init); };
const store = (fetcher: typeof fetch = seen) => { asked.length = 0; return new RaceSectionStore(road, fetcher, () => nowMs); };
const idle = (of: RaceSectionStore) => vi.waitFor(() => { expect((of as unknown as { loading: Set<number> }).loading.size).toBe(0); }, 30_000);
const last = RACE_SECTIONS.length - 1, short = 46, folder = RACE_SECTIONS[short]!.leg.servedAt;
beforeAll(async () => { road = await openRaceRoad(read); });

describe('RaceSectionStore', () => {
  it('loads a section once for everyone who asks, with everything its tiles are made from', async () => {
    const s = store(), [a, b] = await Promise.all([s.section(short), s.section(short)]), about = RACE_INDEX.sections[short]!;
    expect(a).toBe(b); expect(s.counts.loads).toBe(1);
    expect(a.route.id).toBe(about.routeId); expect(a.route.data.undividedFromM).toBe(about.undividedFromM); expect(a.route.source).toBeDefined();
    expect(asked.filter(url => url === folder + about.route.url.slice('/world/'.length))).toHaveLength(1);
    expect(asked.every(url => url.startsWith(folder))).toBe(true);
    expect(s.counts.bytes).toBeGreaterThan([about.route, about.terrain, about.tiles, about.companions!, about.water!].reduce((sum, file) => sum + file.bytes, 0) - 1);
    expect(sectionData(about.routeId)?.companions?.routeId).toBe(about.routeId);
    const tile = [...road.tiles].find(([, at]) => at.index === short)![0], found = await s.tile(tile);
    expect(found).toMatchObject({ index: short, section: a, descriptor: { id: tile } }); expect(found.descriptor.startChainage).toBeLessThan(1);
  });

  it('has the section before a first tile and the one after a last tile ready, and only then', async () => {
    const s = store(), own = [...road.tiles.values()].filter(at => at.index === 45).map(at => at.tile);
    await s.ready(own[3]!.id); expect(s.loadedIndexes).toEqual([45]);
    await s.ready(own.at(-1)!.id); expect(s.loadedIndexes).toEqual([45, 46]);
    await s.ready(own[0]!.id); expect(s.loadedIndexes).toEqual([44, 45, 46]);
    expect(s.counts.loads).toBe(3);
  });

  it('loads what the car reaches within 20 km or 150 s, and lets go of what lies far behind once unused', async () => {
    nowMs = 0;
    const s = store(), { startM, endM } = RACE_SECTIONS[45]!;
    s.near(startM + 10_000, 30); await idle(s); expect(s.loadedIndexes).toEqual([45]);
    s.near(startM + 1000, 30); await idle(s); expect(s.loadedIndexes).toEqual([44, 45]);
    nowMs += 11_000; s.near(endM - 30_000, 100); expect(s.arriving).toBe(false); s.near(endM - 30_000, 210); expect(s.arriving).toBe(true); await idle(s); expect(s.loadedIndexes).toEqual([44, 45, 46]);
    // Behind by more than 25 km, but used less than a minute ago; then held by a tile on the road; then gone.
    const first = [...road.tiles.values()].find(at => at.index === 45)!.tile.id, letGo = s.hold(first);
    nowMs = 30_000; s.trim(startM + 30_000); expect(s.loadedIndexes).toContain(44);
    nowMs = 120_000; s.near(startM + 30_000, 0, true); s.trim(startM + 30_000); expect(s.loadedIndexes).toContain(44);
    letGo(); letGo(); s.near(startM + 30_000, 0, true); expect(s.loadedIndexes).toContain(44);
    nowMs = 240_000; s.near(startM + 30_000, 0); expect(s.loadedIndexes).toEqual([45]);
    // What is asked for all along the road stays.
    expect(sectionData(RACE_INDEX.sections[44]!.routeId)?.companions).toBeUndefined(); expect(sectionCorridor(RACE_INDEX.sections[44]!.routeId)).toBeDefined();
    await s.section(44); expect(sectionData(RACE_INDEX.sections[44]!.routeId)?.companions).toBeDefined();
  });

  it('asks again when the network fails, and forgets a failure that may pass', async () => {
    let fail = 2;
    const s = store((input, init) => String(input).includes('/route-') && fail-- > 0 ? Promise.reject(new TypeError('Failed to fetch')) : seen(input, init));
    await s.section(last); expect(fail).toBe(-1);
    const off = store(() => Promise.reject(new TypeError('Failed to fetch'))), error: unknown = await off.section(last).then(() => null, (reason: unknown) => reason);
    expect(isPassingFailure(error)).toBe(true); expect(off.loadedIndexes).toEqual([]);
    await expect(off.section(last)).rejects.toBeInstanceOf(TypeError); expect(off.counts.loads).toBe(2);
  });

  it('gives up a download that stands still, however long it ran before', async () => {
    vi.useFakeTimers();
    try {
      const s = store((input, init) => Promise.resolve(new Response(new ReadableStream({ start(controller) {
        let sent = 0;
        const timer = setInterval(() => { if (++sent <= 4) controller.enqueue(new Uint8Array(10)); }, 10_000);
        init!.signal!.addEventListener('abort', () => { clearInterval(timer); });
      } }))));
      const failed = s.section(last).then(() => null, (reason: unknown) => reason);
      await vi.advanceTimersByTimeAsync(50_000); expect(s.counts.bytes).toBeGreaterThan(0); expect(s.counts.bytes % 200).toBe(0);
      await vi.advanceTimersByTimeAsync(300_000);
      const error = await failed; expect(error).toMatchObject({ name: 'TimeoutError' }); expect(isPassingFailure(error)).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('says that the page has to be reloaded when this version of the road is gone from the server or changed there', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const gone = store((input, init) => String(input).includes('/route-') ? Promise.resolve(new Response('Not found', { status: 404 })) : seen(input, init));
      const error: unknown = await gone.section(last).then(() => null, (reason: unknown) => reason);
      expect(error).toBeInstanceOf(SectionUnavailableError); expect((error as Error).message).toBe(GAME_UPDATED); expect(isPassingFailure(error)).toBe(false);
      await expect(gone.section(last)).rejects.toBe(error); expect(gone.counts.loads).toBe(1);
      const caches: Array<RequestCache | undefined> = [];
      const other = store(async (input, init) => { if (!String(input).includes('/stream-manifest') && !String(input).includes('/water-')) return seen(input, init); caches.push(init?.cache); const bytes = new Uint8Array(await (await seen(input, init)).arrayBuffer()); bytes[bytes.length - 3]! ^= 1; return new Response(bytes); });
      await expect(other.section(last)).rejects.toBeInstanceOf(SectionUnavailableError);
      // The second try goes past the browser's own copy.
      expect(caches).toContain('reload');
      // A copy that only the browser had wrong is replaced, and the section loads.
      const stale = store(async (input, init) => { const response = await seen(input, init); return String(input).includes('/water-') && init?.cache !== 'reload' ? new Response('{}') : response; });
      expect((await stale.section(last)).route.id).toBe(RACE_INDEX.sections[last]!.routeId);
    } finally { warn.mockRestore(); }
  });

  it('refuses an index made for other sections', async () => {
    await expect(openRaceRoad(read, { ...RACE_INDEX, sections: RACE_INDEX.sections.slice(0, -1) })).rejects.toThrow('race:bake');
  });
});

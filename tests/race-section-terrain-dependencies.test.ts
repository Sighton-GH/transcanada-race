import { beforeEach, expect, it, vi } from 'vitest';
import { sectionTileReader, type PilotSection, type SectionTile } from '../src/app/race-section-tiles';
import { readNationalPackage, type NationalManifest, type NationalTileData, type NationalTileDescriptor } from '../src/world/national-data';

// This exercises the real joined-tile reader's terrain dependency gate without loading
// the large road package. Tile decoding is tested independently by the package suite.
vi.mock('../src/world/national-data', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/world/national-data')>();
  return { ...actual, readNationalPackage: vi.fn(async () => ({ samples: [], sourceSections: [] }) as unknown as NationalTileData) };
});

function fixture(at: number, start: number, end: number, offline: number[] = []) {
  const loads = [0, 1, 2].map(i => vi.fn(async () => {
    if (offline.includes(i)) throw new Error(`section ${i} terrain offline`);
  }));
  const sections: PilotSection[] = loads.map((terrainReady, i) => ({
    route: {} as PilotSection['route'], startM: 5000 * i, endM: 5000 * (i + 1), offsetM: 5000 * i,
    routeSha256: '', terrainSha256: '', fetch: vi.fn<typeof fetch>(), servedAt: '/world/', terrainReady,
  }));
  const section = sections[at]!;
  const descriptor = { id: 'tile', startChainage: start, endChainage: end, path: 'world/tile.bin' } as NationalTileDescriptor;
  const source: SectionTile = { section, descriptor: { ...descriptor, startChainage: start - section.offsetM, endChainage: end - section.offsetM }, manifest: {} as NationalManifest };
  const reader = sectionTileReader(new Map([[descriptor.id, source]]), new WeakMap(), sections);
  const read = (signal = new AbortController().signal) => reader(descriptor, source.manifest, '', { signal });
  return { read, loads, section };
}

beforeEach(() => { vi.mocked(readNationalPackage).mockClear(); });

it('opens a launch tile with its own terrain even when the distant next section is offline', async () => {
  const f = fixture(0, 0, 1000, [1]);
  await expect(f.read()).resolves.toMatchObject({ startChainage: 0, endChainage: 1000 });
  expect(f.loads.map(load => load.mock.calls.length)).toEqual([1, 0, 0]);
  expect(readNationalPackage).toHaveBeenCalledOnce();
});

it('streams an interior tile without waiting for either unrelated neighbour', async () => {
  const f = fixture(1, 6000, 7000, [0, 2]);
  await expect(f.read()).resolves.toMatchObject({ startChainage: 6000, endChainage: 7000 });
  expect(f.loads.map(load => load.mock.calls.length)).toEqual([0, 1, 0]);
});

it.each([[5000, 6000, 0, [1, 1, 0]], [9000, 10000, 2, [0, 1, 1]]] as const)(
  'retains the exact neighbour terrain dependency at a real join (%s–%s)', async (start, end, unavailable, expected) => {
    const f = fixture(1, start, end, [unavailable]);
    await expect(f.read()).rejects.toThrow(`section ${unavailable} terrain offline`);
    expect(f.loads.map(load => load.mock.calls.length)).toEqual(expected);
    expect(readNationalPackage).not.toHaveBeenCalled();
  },
);


it('detaches a cancelled tile waiter immediately without aborting terrain shared with another tile', async () => {
  const f = fixture(1, 6000, 7000), obsolete = new AbortController();
  let finish!: () => void;
  const terrain = new Promise<void>(resolve => { finish = resolve; });
  f.section.terrainReady = () => terrain;
  const old = f.read(obsolete.signal).then(() => 'resolved', error => (error as Error).name);
  const live = f.read();
  obsolete.abort();
  // The old waiter must finish before the shared download does. This is a generous
  // fallback for the pre-fix unresolved promise, not a performance benchmark.
  const cancelled = await Promise.race([old, new Promise<string>(resolve => setTimeout(() => resolve('still waiting'), 50))]);
  expect(readNationalPackage).not.toHaveBeenCalled();
  finish();
  await expect(live).resolves.toMatchObject({ startChainage: 6000 });
  expect(cancelled).toBe('AbortError');
  expect(readNationalPackage).toHaveBeenCalledOnce();
});

it('does not begin any terrain download for an already-aborted tile request', async () => {
  const f = fixture(1, 6000, 7000), obsolete = new AbortController();
  obsolete.abort();
  await expect(f.read(obsolete.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(f.loads.map(load => load.mock.calls.length)).toEqual([0, 0, 0]);
  expect(readNationalPackage).not.toHaveBeenCalled();
});

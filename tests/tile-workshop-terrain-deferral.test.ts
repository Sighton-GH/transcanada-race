import { expect, it, vi } from 'vitest';
import { TileWorkshopHost } from '../src/app/tile-workshop-host';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { loadShellTerrain, loadWorld, loadWorldShell } from '../src/world/load-world';
import { RACE_SECTIONS } from '../src/race/legs';

// Use the actual workshop opener and section loader, but small package shells. A full
// later-section load fails (its terrain is offline); joining route shells still works.
vi.mock('../src/world/load-world', async () => {
  const { RACE_SECTIONS } = await import('../src/race/legs');
  const findSection = async (fetcher: typeof fetch) => {
    const path = await (await fetcher('/world/route-manifest.json')).text();
    const section = RACE_SECTIONS.find(s => path === `${s.leg.servedAt}route-manifest.json`);
    if (!section) throw new Error('unexpected package request');
    return section;
  };
  const shell = (section: typeof RACE_SECTIONS[number]) => ({
    route: { id: section.leg.routeId, length: section.endM - section.offsetM, data: { nationalChainageOffsetMetres: section.leg.nationalChainageOffsetM }, sample: () => ({ width: 10 }), widen: () => {}, dividedShare: () => 0 },
    manifest: { route: { sha256: 'route' }, terrain: { sha256: 'terrain' } },
  });
  const terrain = { waterLevelLocal: 42, sampleHeight: () => 123 };
  return {
    loadWorld: vi.fn(async (fetcher: typeof fetch) => {
      const section = await findSection(fetcher);
      if (section !== RACE_SECTIONS[0]) throw new Error('distant terrain unavailable');
      return { ...shell(section), terrain };
    }),
    loadWorldShell: vi.fn(async (fetcher: typeof fetch) => shell(await findSection(fetcher))),
    loadShellTerrain: vi.fn(async () => terrain),
  };
});
vi.mock('../src/app/world-streaming-pilot', () => ({ WorldStreamingPilot: { workshop: vi.fn(async () => ({})) } }));

it('opens the geometry worker with later terrain offline and fetches it only when demanded', async () => {
  const post = vi.fn(), fetcher: typeof fetch = async input => new Response(String(input));
  const host = new TileWorkshopHost(post, fetcher);
  host.receive({ type: 'open', lengthM: RACE_SECTIONS.at(-1)!.endM });
  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  expect(post.mock.calls[0]![0]).toEqual({ type: 'ready' });
  expect(loadWorld).toHaveBeenCalledOnce();
  expect(loadWorldShell).toHaveBeenCalledTimes(RACE_SECTIONS.length - 1);
  expect(loadShellTerrain).not.toHaveBeenCalled();
  const sections = vi.mocked(WorldStreamingPilot.workshop).mock.calls[0]![3];
  const later = sections[1]!;
  expect(later.grading).toBeUndefined();
  await later.terrainReady!();
  expect(loadShellTerrain).toHaveBeenCalledOnce();
  expect(later.grading?.waterLevelLocal).toBe(42);
  expect(later.grading?.ground?.(1, 2)).toBe(123);
  await later.terrainReady!();
  expect(loadShellTerrain).toHaveBeenCalledOnce();
});

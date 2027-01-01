import { expect, it, vi } from 'vitest';
import { LAND } from '../src/world/land-classes';
import { OpenCell, type LandCell } from '../src/world/land-map';
import { LandCells } from '../src/world/land-cells';
import { LandUseMap } from '../src/world/land-use';

const data: LandCell = { schema: 'tcr-land-cell/1', i: 0, j: 0, region: 'north-shore',
  land: [[LAND.wood, [[0, 0, 2000, 0, 0, 2000, -2000, 0, 0, -2000]]]], streets: [], rails: [], rivers: [], power: [], buildings: [], things: [] };
const wood = new OpenCell(data), empty = new OpenCell({ ...data, land: [] });

it.each([false,true])('reclassifies incomplete land after the network recovers (partial = %s)', async partial => {
  const cells = new LandCells('fixture', vi.fn());
  let failed = false;
  Object.assign(cells, {
    keys: () => partial ? ['empty', 'wood'] : ['wood'],
    cell: async (key:string) => {
      if (key === 'empty') return empty;
      if (!failed) { failed = true; return null; }
      return wood;
    },
  });
  const map = new LandUseMap(cells);
  const first = await map.read(100, 100, 101, 101);
  expect(first.at(100,100)).toBe(LAND.none); // Safe fallback for the transient missing cell.
  expect(first.cells).toContain(wood); // The second request for raw cells already recovered.
  const second = await map.read(100,100,101,101);
  expect(second.at(100,100)).toBe(LAND.wood);
  expect(second.cells).toContain(wood);
});

it('keeps genuinely unmapped squares cached instead of rebuilding every time', async () => {
  const cells = new LandCells('fixture', vi.fn()), keys = vi.fn(() => []);
  Object.assign(cells,{ keys });
  const map = new LandUseMap(cells);
  expect((await map.read(100,100,101,101)).at(100,100)).toBe(LAND.none);
  expect((await map.read(100,100,101,101)).at(100,100)).toBe(LAND.none);
  expect(keys).toHaveBeenCalledTimes(3); // one square and two raw-cell reads
});

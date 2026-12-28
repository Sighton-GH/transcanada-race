import { expect, it } from 'vitest';
import { bankRails, type BankRail } from '../src/world/bank-rails';
import { LAND } from '../src/world/land-classes';
import type { LandUse } from '../src/world/land-use';
import type { WorldRoute } from '../src/world/route';

const route = { frame: { toLocal: () => ({ x: 1e6, y: 0, z: 1e6 }) } } as unknown as WorldRoute, anchor = { x: 0, y: 0, z: 0 };
/** Ten metres of rail for every row, along z, with the bank towards +x. */
const rail = (z: number): BankRail => {
  const section = (at: number): [number, number, number][] => [[-.06, -.22, at], [.23, -.22, at], [.18, .82, at], [.02, .82, at]];
  return { from: [0, 0, z], to: [0, 0, z + 10], out: [1, 0], a: section(z), b: section(z + 10) };
};
const land = (at: (x: number, z: number) => number) => ({ at } as unknown as LandUse);
const reach = (p: ArrayLike<number>) => { const z = Array.from(p).filter((_, i) => i % 3 === 2); return [Math.min(...z), Math.max(...z)]; };

it('puts a rail on a high bank, whether the land is known or not', () => {
  for (const use of [undefined, null, land(() => LAND.none)]) expect(reach(bankRails(route, [rail(0), rail(10)], anchor, use)!.positions)).toEqual([0, 20]);
});
it.each([['street', LAND.street], ['parking lot', LAND.parking]])('leaves the way open into a %s beside the road', (_name, kind) => {
  const rails = [0, 10, 20, 30].map(rail), entrance = land((x, z) => x > .8 && z > 23 && z < 27 ? kind : LAND.none);
  expect(reach(bankRails(route, rails.slice(0, 3), anchor, entrance)!.positions)).toEqual([0, 20]);
  expect(reach(bankRails(route, rails.slice(3), anchor, entrance)!.positions)).toEqual([30, 40]);
  // A car turns in: an entrance that begins right behind the rail's end is one too.
  expect(bankRails(route, [rail(28)], anchor, entrance)).toBeUndefined();
});

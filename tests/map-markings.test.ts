import { expect, it } from 'vitest';
import type { WorldRoute } from '../src/world/route';
import { routeMarkings } from '../src/world/styles/markings';
it('finds the paint of each leg along the joined road', () => {
  const all = { a: { arrows: [50], zones: [[0, 1], [80, 0]] }, b: { arrows: [10], zones: [[0, 0], [30, 1]] } }, section = (id: string, startM: number, offsetM: number) => ({ route: { id }, startM, offsetM });
  const joined = { id: 'race', sections: [section('a', 0, 0), section('b', 100, 98)] } as unknown as WorldRoute;
  expect(routeMarkings(joined, all)).toEqual({ arrows: [50, 108], zones: [[0, 1], [80, 0], [100, 0], [128, 1]] });
  expect(routeMarkings({ id: 'b', sections: [] } as unknown as WorldRoute, all)!.arrows).toEqual([10]);
  expect(routeMarkings(joined, undefined)).toBeUndefined();
});

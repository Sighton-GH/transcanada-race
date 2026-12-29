import { expect, it } from 'vitest';
import { direction } from '../scripts/map-maker/drive';
import type { RoutePackage } from '../src/world/route';
it('reverses nonuniform stations without modifying the package', () => {
  const pkg = { points: [0, 4, 12].map(chainage => ({ chainage })) } as RoutePackage;
  expect(direction(pkg, true).points.map(p => p.chainage)).toEqual([0, 8, 12]);
  expect(pkg.points[0].chainage).toBe(0);
});

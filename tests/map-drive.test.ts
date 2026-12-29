import { expect, it } from 'vitest';
import { backwards } from '../scripts/map-maker/drive';
import type { WorldRoute } from '../src/world/route';
it('turns a road round for a driver from its far end', () => {
  const point = (chainage: number) => ({ chainage, x: 0, z: chainage, heading: 0, grade: .05, width: 8 });
  const road = { length: 100, sample: point, project: (x: number, z: number) => ({ chainage: z, lateral: x, distance: Math.abs(x), sample: point(z) }) } as unknown as WorldRoute, back = backwards(road);
  expect(back.sample(10)).toMatchObject({ chainage: 10, z: 90, heading: Math.PI, grade: -.05 });
  expect(back.project(3, 80, 15)).toMatchObject({ chainage: 20, lateral: -3 });
  expect(back.length).toBe(100);
});

import { readFileSync } from 'node:fs';
import { it,expect } from 'vitest';
// @ts-expect-error Offline compiler.
import { signatureBridges, ROUTE } from '../scripts/highway-structures.mjs';
import type { RoutePackage } from '../src/world/route';

it('moves bridge ends, the Port Mann towers and Narrows truss with the road stationing',()=>{
  const route: RoutePackage=JSON.parse(readFileSync(ROUTE,'utf8'));
  const before=signatureBridges(route);
  for(const p of route.points) p.chainage+=385;
  const after=signatureBridges(route);
  for(const i of [0,1]){
    for(const key of ['fromM','toM']) expect(after[i][key]-before[i][key]).toBeCloseTo(385,2);
  }
  expect(after[0].towersM[0]-before[0].towersM[0]).toBeCloseTo(385,2);
  expect(after[1].mainToM-after[1].mainFromM).toBe(335);
});

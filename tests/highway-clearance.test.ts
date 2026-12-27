/** GEO-08, VIS-21: no road, wall, barrier, pier or slope stands in the highway's own lanes. */
import { describe, expect, it } from 'vitest';
import { highwayClearance } from './support/highway-clearance';

/** Places where a mapped road, path or ramp comes close. `TCR_HIGHWAY=from-to` (km) looks at any other stretch. */
const RANGES: ReadonlyArray<readonly [string, number, number]> = [
  ['Horseshoe Bay', 0, 2400], ['Port Mann Bridge and Clow Greenway', 45600, 49000], ['202 Street', 58700, 59300], ['Hope', 169400, 170900], ['Kamloops', 435800, 436900], ['Old Spallumcheen Road', 583700, 584000], ['Big Eddy Road at Revelstoke', 655000, 655400], ['Banff', 943000, 943900],
];
describe('the highway', () => {
  for (const [name, from, to] of RANGES) it(`has nothing in its lanes: ${name}`, async () => {
    const { metres, found } = await highwayClearance(from, to);
    expect(metres).toBeGreaterThan((to - from) * .99 - 3);
    expect(found).toEqual([]);
  }, 180_000);
  const asked = process.env.TCR_HIGHWAY?.split('-').map(Number);
  it.skipIf(!asked)('has nothing in its lanes where asked', async () => {
    const { metres, found } = await highwayClearance(asked![0]! * 1000, asked![1]! * 1000);
    console.log(`${metres} m, ${found.length} findings`); for (const f of found) console.log(JSON.stringify(f));
    expect(found).toEqual([]);
  }, 900_000);
});

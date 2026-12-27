/** GEO-08, VIS-21: nothing of a bridge, wall, barrier or slope stands in a mapped ramp or crossroad, and its pavement has no ledges. */
import { describe, expect, it } from 'vitest';
import { linkClearance } from './support/link-clearance';

/** Interchanges with loops, stacked bridges and tunnels. `TCR_LINKS=from-to` (km) looks at any other stretch. */
const RANGES: ReadonlyArray<readonly [string, number, number, number]> = [
  ['Horseshoe Bay and Eagleridge', 0, 3000, 12], ['Lonsdale to Lynn Valley', 16000, 21000, 25], ['Cassiar and Hastings', 24000, 26500, 18],
  ['Kensington', 28000, 29500, 5], ['Cape Horn to the Port Mann Bridge', 43000, 47500, 12], ['Mount Lehman to Clearbrook', 82000, 87000, 5], ['Kamloops', 440000, 447000, 15], ['Banff', 938000, 943900, 8],
  ['Hope ramp loop', 173400, 174000, 1], ['Savona fuel stop junction', 399700, 400400, 1],
  ['Salmon Arm roundabout', 550300, 551000, 5], ['Bow Valley Parkway', 933500, 934400, 5],
];

describe('mapped ramps and crossroads', () => {
  for (const [name, from, to, least] of RANGES) it(`are clear: ${name}`, async () => {
    const { links, blocked } = await linkClearance(from, to);
    expect(links).toBeGreaterThanOrEqual(least);
    expect(blocked).toEqual([]);
  }, 180_000);

  const asked = process.env.TCR_LINKS?.split('-').map(Number);
  it.skipIf(!asked)('are clear where asked', async () => {
    const { links, blocked } = await linkClearance(asked![0]! * 1000, asked![1]! * 1000);
    console.log(`${links} links, ${blocked.length} findings`); for (const b of blocked) console.log(JSON.stringify(b));
    expect(blocked).toEqual([]);
  }, 600_000);
});

/**
 * A lined tunnel is only a tunnel in the world if its route stations say so. The lining, the
 * corridor grading and the tunnel crown read the lined span (src/world/tunnel-lining.ts), while
 * the terrain cover (scripts/hwy1/build-leg.mjs), the road signs, the scenes, the rock pieces and
 * the passing zones read the station structure. Where the flags stop short, the bore is lined but
 * drawn and treated as open road.
 *
 * China Bar Tunnel is the one bore where the two disagree: the corridor survey recorded the 250 m
 * the NRN segment covers (tools/corridor/hope-calgary-highway-1.json) against the MOT structure
 * record's 637.12 m, so the hope-cache-creek leg flags 222 m of a 635 m lining. The survey entry
 * now carries the MOT extent, and this test fails until the leg is rebuilt from it.
 */
import { describe, expect, it } from 'vitest';
import { TUNNEL_STRUCTURE_COVERAGE, tunnelSpans, tunnelStructureGaps } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

/** A synthetic route: stations every 10 m, flagged tunnel between the given chainages. */
function route(flagged: Array<[number, number]>) {
  const on = (s: number) => flagged.some(([a, b]) => s >= a && s <= b);
  return {
    length: 1000,
    points: Array.from({ length: 101 }, (_, i) => ({ chainage: i * 10, structure: on(i * 10) ? 'tunnel' : 'road' })),
    sample: (s: number) => ({ structure: on(s) ? 'tunnel' : 'road' }),
  };
}

describe('the station structure flags cover the whole lined tunnel', () => {
  it('reports a lined span the flags stop short of', () => {
    const gaps = tunnelStructureGaps(route([[100, 300]]), [[100, 600]]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.from).toBe(100);
    expect(gaps[0]!.to).toBe(600);
    expect(gaps[0]!.covered).toBeCloseTo(0.4, 2);
    expect(gaps[0]!.covered).toBeLessThan(TUNNEL_STRUCTURE_COVERAGE);
  });

  it('reports nothing when the flags run the length of the lining', () => {
    expect(tunnelStructureGaps(route([[100, 600]]), [[100, 600]])).toEqual([]);
  });

  it('flags China Bar Tunnel and no other bore on the route', async () => {
    const { route: worldRoute } = await raceWorld();
    expect(tunnelSpans(worldRoute).length).toBe(15);
    const gaps = tunnelStructureGaps(worldRoute);
    // The one gap, and it clears when the rebuilt leg flags the whole 635 m bore.
    expect(gaps.map((g) => [Math.round(g.from), Math.round(g.to)])).toEqual([[227_703, 228_338]]);
    for (const gap of gaps) expect(gap.covered, `km ${gap.from / 1000}`).toBeLessThan(TUNNEL_STRUCTURE_COVERAGE);
  });
});

import { describe, expect, it } from 'vitest';
import { VIEW_STEP_M, viewPrefetch } from '../src/app/swept-collision-span';
import type { NationalDemand } from '../src/world/national-streaming';
import type { WorldRoute } from '../src/world/route';

describe('G12 the road is loaded as far as it is drawn', () => {
  const route = { length: 100_000 } as WorldRoute, demand: NationalDemand = { chainage: 40_000, velocityMps: 30, latencySeconds: 4, brakingDecelerationMps2: 8, actorSpans: [{ startChainage: 39_990, endChainage: 40_200 }] };
  const reach = (d: NationalDemand) => Math.max(...d.actorSpans!.map(s => s.endChainage)) - 40_000;
  it('asks for everything up to the render distance and drops nothing the drive needs', () => {
    const wide = viewPrefetch(route, demand, 10_000, () => true);
    expect(reach(wide)).toBe(10_000); expect(wide.actorSpans![0]).toEqual(demand.actorSpans![0]);
    expect(reach(viewPrefetch(route, { ...demand, chainage: 95_000 }, 10_000, () => true))).toBe(60_000); // Stops at the end of the road.
  });
  it('prefetches the visible road behind the route station when the car faces west', () => {
    const west = viewPrefetch(route, demand, 10_000, () => true, -1);
    expect(west.actorSpans).toEqual([...demand.actorSpans!, {startChainage:30_000,endChainage:40_000}]);
    const nearStart = viewPrefetch(route, {...demand,chainage:500}, 10_000, () => true, -1);
    expect(nearStart.actorSpans!.at(-1)).toEqual({startChainage:0,endChainage:500});
    const limited = viewPrefetch(route,demand,10_000,d=>d.actorSpans!.at(-1)!.startChainage>=34_000,-1);
    expect(limited.actorSpans!.at(-1)).toEqual({startChainage:34_400,endChainage:40_000});
    expect(viewPrefetch(route,demand,10_000,()=>false,-1)).toBe(demand);
  });
  it('is shortened a tile at a time where memory is short, down to what the drive itself needs', () => {
    expect(reach(viewPrefetch(route, demand, 10_000, d => reach(d) <= 6000))).toBe(10_000 - 2 * VIEW_STEP_M);
    expect(viewPrefetch(route, demand, 10_000, () => false)).toBe(demand);
  });
});

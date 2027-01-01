/**
 * G02: the Highway 5 merge at km 435 keeps its divided road, but the westbound line had a 1.6 km
 * hole between two stretches there: no carriageway for the other direction, no lane for oncoming
 * traffic to follow. src/world/westbound.ts now interpolates the two stretches either side across
 * a gap, and leaves a gap with a stretch on one side only (where a divided stretch ends) alone.
 */
import { describe, expect, it } from 'vitest';
import { westboundProfile } from '../src/world/westbound';
import { raceWorld } from './support/ground-tiles';

describe('the other carriageway runs across a gap in the westbound line', () => {
  it('has a continuous carriageway through the Highway 5 merge, with no step at either end', async () => {
    const { route } = await raceWorld();
    const widths: number[] = [];
    for (let s = 434_800; s <= 436_900; s += 25) {
      const p = westboundProfile(route.id, s);
      expect(p, `westbound at km ${s / 1000}`).toBeDefined();
      expect(p!.width, `width at km ${s / 1000}`).toBeGreaterThan(0);
      widths.push(p!.width);
    }
    // No step at either end of the gap: a step would show as metres in one 25 m move.
    for (let i = 1; i < widths.length; i++) expect(Math.abs(widths[i]! - widths[i - 1]!), `km ${(434_800 + i * 25) / 1000}`).toBeLessThan(1);
  });

  it('still has no other carriageway where the divided road ends', async () => {
    const { route } = await raceWorld();
    // Well past the last divided stretch on this package there is nothing to bridge.
    expect(westboundProfile(route.id, 700_000)).toBeUndefined();
  });
});

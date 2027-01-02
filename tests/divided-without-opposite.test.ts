/**
 * G02/G16: a short one-way map way with no opposite way beside it is a mapping artefact, not a
 * divided road. At km 584.6 (Sicamous) and km 609.9 (Three Valley Gap) the lane survey used to
 * take it as divided: the pavement fell from 9.0 m to a single 5.4 m lane and nothing was drawn
 * for oncoming traffic, on a road the corridor survey calls two-lane with no median.
 * src/world/lane-survey.ts now keeps such a stretch two-way.
 */
import { describe, expect, it } from 'vitest';
import { raceWorld } from './support/ground-tiles';

describe('a divided span with no opposite carriageway stays two-way', () => {
  it('keeps the pavement two lanes wide at Sicamous and at Three Valley Gap', async () => {
    const { route } = await raceWorld();
    for (const km of [584.7, 609.9]) {
      const s = route.sample(km * 1000);
      expect(route.twoWayAt(km * 1000), `km ${km} two-way`).toBe(true);
      expect(s.width, `km ${km} width`).toBeGreaterThanOrEqual(8.9);
    }
  });

  it('leaves the open two-way road between them as it was', async () => {
    const { route } = await raceWorld();
    expect(route.twoWayAt(590_000)).toBe(true);
    expect(route.sample(590_000).width).toBeCloseTo(9, 1);
  });
});

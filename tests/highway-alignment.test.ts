import { expect, it } from 'vitest';
import { alignments } from '../src/world/generated/alignments';
import { migrateCanyonReplay } from '../src/world/canyon-migration';
import { easeCentreline } from '../src/world/centreline-easing';
import { JOIN_TURN_M } from '../src/world/route-sections';
import { loadRaceWorld } from '../src/world/race-world';
import { WorldRoute } from '../src/world/route';
import type { ReplayData } from '../src/race/replay';
import { raceWorldFetch } from './support/race-world-fetch';

// G02/G03: check actual package and joined frames, including the version
// used by saves made after the first Golden change and before this series.
it('keeps a legacy replay in its lane through each alignment change', async () => {
  const { route } = await loadRaceWorld(raceWorldFetch());
  let tested = 0;
  for (const section of route.sections) {
    const spans = alignments[section.route.id];
    if (!spans) continue;
    const source = section.route.source.data;
    const { points } = easeCentreline(source.points, source.origin, { denseStartM: JOIN_TURN_M + 10 });
    const old = new WorldRoute({ ...source, points, origin: route.data.origin, eased: true });
    for (const { from, to } of spans) {
      const local = (from + to) / 2, progressM = section.offsetM + local;
      const p = old.sample(local), next = route.sample(progressM);
      const car = { id: 'player', x: p.x + 1.6 * Math.cos(p.heading), y: p.y + .8,
        z: p.z - 1.6 * Math.sin(p.heading), heading: p.heading };
      const replay = { canyonVersion: 1, frames: [{ progressM, vehicles: [car] }] } as ReplayData;
      migrateCanyonReplay(route, replay);
      expect(car.x).toBeCloseTo(next.x + 1.6 * Math.cos(next.heading), 4);
      expect(car.z).toBeCloseTo(next.z - 1.6 * Math.sin(next.heading), 4);
      expect(car.y).toBeCloseTo(next.y + .8, 4);
      expect(car.heading).toBeCloseTo(next.heading, 5);
      const first = { ...car };
      migrateCanyonReplay(route, replay);
      expect(car).toEqual(first);
      tested++;
    }
  }
  expect(tested).toBe(Object.values(alignments).flat().length);
  expect(tested).toBeGreaterThan(30);
}, 120_000);

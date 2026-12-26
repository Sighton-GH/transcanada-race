import { describe, expect, it } from 'vitest';
import { grainAlong, grainAt } from '../src/world/road-link-meshes';
import { linkPlans } from '../src/world/road-links';
import { raceWorld } from './support/ground-tiles';

describe('G03/G22 ramp transitions on the joined route', () => {
  it('carries the grain and lane height through exit and entry noses in both directions', async () => {
    const race = await raceWorld(), directions = new Set<string>(), faults: string[] = [];
    for (const section of race.sections) for (const plan of linkPlans(section.world.route)) for (const link of plan.links) {
      if (link.spec.kind !== 'ramp') continue;
      const along = grainAlong(link), rows = link.rows;
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1]!, b = rows[i]!;
        if (a.beside === b.beside) continue;
        const exit = a.beside, end = exit ? link.leaves : link.joins;
        if (!end) continue;
        directions.add((exit ? 'exit-' : 'entry-') + end.carriageway);
        const step = b.u - a.u;
        const across = Math.abs(grainAt(a, a.laneLeft) - grainAt(b, b.laneLeft));
        const length = Math.abs((along(b) - along(a)) * 3);
        const rise = Math.abs(a.y + a.tilt * a.laneLeft - b.y - b.tilt * b.laneLeft);
        if (across > .001 || Math.abs(length - step) > .001 || rise > .12 * step + .1)
          faults.push(`${link.spec.id} km ${((b.s + section.offsetM) / 1000).toFixed(3)} rise ${rise.toFixed(2)} over ${step.toFixed(2)} m`);
      }
    }
    expect(directions.size).toBe(4);
    expect(faults).toEqual([]);
  }, 120000);
});

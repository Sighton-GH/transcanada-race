/** GEO-08, VIS-21: a lane beside the highway keeps the highway's height, and no mapped ramp of the whole race has a sudden slope. */
import { describe, expect, it } from 'vitest';
import { frameAt } from '../src/world/interchanges';
import { highwaySide, linkPlans, type LinkPlan } from '../src/world/road-links';
import type { WorldRoute } from '../src/world/route';
import { raceWorld } from './support/ground-tiles';

/** A hillside road may be steep for a few metres (Cypress Bowl Road, 1.3 m in 5 m); nothing may be a step. */
const STEEPEST = .21, SHORT_M = 1.4;

async function everyLink(look: (route: WorldRoute, link: LinkPlan, offsetM: number) => void): Promise<number> {
  const race = await raceWorld(); let count = 0;
  for (const section of race.sections) {
    const route = section.world.route;
    for (const plan of linkPlans(route, 0, route.length)) for (const link of plan.links) if (link.spec.kind !== 'path') { count++; look(route, link, section.offsetM); }
  }
  return count;
}

describe('heights of every mapped link', () => {
  it('keeps each lane beside the highway at the edge of the highway', async () => {
    const off: string[] = []; let lanes = 0;
    const links = await everyLink((route, link, offsetM) => {
      for (const row of link.rows) {
        if (!row.beside) continue; lanes++;
        const f = frameAt(route, row.s), edge = highwaySide(route, row.s, row.nx * f.nx + row.nz * f.nz > 0 ? 1 : -1).height;
        if (Math.abs(row.y - edge) > .3) off.push(`${link.spec.id} at ${(row.s + offsetM).toFixed(0)}: ${(row.y - edge).toFixed(2)}`);
      }
    });
    expect(links).toBeGreaterThan(600); expect(lanes).toBeGreaterThan(15_000); expect(off).toEqual([]);
  }, 120_000);

  it('has no sudden slope on a ramp, where two of them join or part, or beside a long bridge', async () => {
    const steep: string[] = [];
    await everyLink((_route, link, offsetM) => {
      if (link.spec.kind !== 'ramp') return;
      const { rows } = link;
      for (let i = 1; i < rows.length;) {
        let j = i, rise = 0;
        while (j < rows.length && !rows[j]!.hideAll && Math.abs(rows[j]!.y - rows[j - 1]!.y) > STEEPEST * Math.max(.5, rows[j]!.u - rows[j - 1]!.u)) { rise += rows[j]!.y - rows[j - 1]!.y; j++; }
        if (j > i && Math.abs(rise) > SHORT_M) steep.push(`${link.spec.id} at ${(rows[i]!.s + offsetM).toFixed(0)}: ${rise.toFixed(1)} m in ${(rows[j - 1]!.u - rows[i - 1]!.u).toFixed(0)} m`);
        i = Math.max(j, i + 1);
      }
    });
    expect(steep).toEqual([]);
  }, 120_000);

  it('leaves a road on the ground under the Port Mann Bridge down there', async () => {
    let seen = 0, highest = -Infinity;
    await everyLink((route, link, offsetM) => {
      const m = link.rows[0]!.s + offsetM; if (link.spec.id !== 'c254' || m < 46_000 || m > 47_000) return; seen++;
      for (const row of link.rows) highest = Math.max(highest, row.y - highwaySide(route, row.s, 1).height);
    });
    expect(seen).toBe(1); expect(highest).toBeLessThan(-30);
  }, 120_000);
});

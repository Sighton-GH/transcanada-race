/** GEO-08, VIS-21: a lane beside the highway keeps the highway's height, and no mapped ramp of the whole race has a sudden slope. */
import { describe, expect, it } from 'vitest';
import { frameAt } from '../src/world/interchanges';
import { highwaySide, innerEdge, linkPlans, roundCrests, type LinkPlan } from '../src/world/road-links';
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
        const f = frameAt(route, row.s), edge = (link.spec.median ? innerEdge : highwaySide)(route, row.s, row.nx * f.nx + row.nz * f.nz > 0 ? 1 : -1).height;
        if (link.spec.median) expect(row.y + row.tilt * row.right).toBeCloseTo(edge, 3);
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

  it('has no edge on a side road that throws a car off it, also where one climbs out from under the highway to a road beside it', async () => {
    const sharp: string[] = [];
    await everyLink((_route, link, offsetM) => {
      if (link.spec.kind !== 'road' && link.spec.kind !== 'ramp') return; const { rows } = link;
      for (let i = 1; i < rows.length - 1; i++) {
        const a = rows[i]!.u - rows[i - 1]!.u, b = rows[i + 1]!.u - rows[i]!.u; if (a < 1 || b < 1) continue;
        const edge = (rows[i]!.y - rows[i - 1]!.y) / a - (rows[i + 1]!.y - rows[i]!.y) / b; if (edge > .2) sharp.push(`${link.spec.id} at ${(rows[i]!.s + offsetM).toFixed(0)}: ${edge.toFixed(2)}`);
      }
    });
    // Before 27 December 2026 there were five: Broderick Creek Frontage Road, and Salmon River Road between its two roundabouts.
    expect(sharp).toEqual([]);
  }, 120_000);

  it('brings a loop round to its own start at one height', async () => {
    const steps: string[] = []; let loops = 0;
    await everyLink((_route, link, offsetM) => {
      if (link.spec.kind !== 'road') return; const { rows } = link;
      for (const end of [0, rows.length - 1]) {
        const a = rows[end]!, on = rows.filter(r => Math.abs(r.u - a.u) > 60 && Math.hypot(r.x - a.x, r.z - a.z) < a.right - a.left).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
        if (!on || Math.abs(on.y - a.y) > 4) continue; loops++; // Farther apart than that it passes over itself.
        if (Math.abs(on.y - a.y) > .3) steps.push(`${link.spec.id} at ${(a.s + offsetM).toFixed(0)}: ${(on.y - a.y).toFixed(2)}`);
      }
    });
    // Until 27 December 2026 McCallum Road's roundabout at km 89.7 had a step of 2 m where it closes.
    expect(loops).toBeGreaterThan(5); expect(steps).toEqual([]);
  }, 120_000);

  it('leaves a road on the ground under the Port Mann Bridge down there', async () => {
    let seen = 0; const up: string[] = [], original: number[] = [];
    await everyLink((route, link, offsetM) => {
      // c254 became c268. Its last row still lands at the same chainage.
      if (link.spec.kind === 'road' && Math.abs(link.rows.at(-1)!.s + offsetM - 46_261.49) < 1)
        original.push(Math.max(...link.rows.map(row => row.y - highwaySide(route, row.s, 1).height)));
      if (link.spec.kind !== 'road' || link.spec.bridges || !link.rows.every(row => row.s + offsetM > 45_900 && row.s + offsetM < 46_400)) return; seen++;
      if (!link.rows.every(row => row.y - highwaySide(route, row.s, 1).height < -25)) up.push(link.spec.id);
    });
    expect(original).toHaveLength(1); expect(original[0]).toBeLessThan(-30);
    expect(seen).toBeGreaterThan(5); expect(up).toEqual([]);
  }, 120_000);
  describe('brows', () => {
    const us = Array.from({ length: 41 }, (_, i) => i * 5), fall = (y: readonly number[], i: number) => (y[i]! - y[i - 1]!) / 5 - (y[i + 1]! - y[i]!) / 5, sharpest = (y: readonly number[]) => Math.max(...us.slice(1, -1).map((_, i) => fall(y, i + 1)));
    // Up at 7 % to 100 m, then down at 6 % and level from 175 m on: the edge a car flies off.
    const brow = us.map(u => u <= 100 ? u * .07 : Math.max(2.5, 7 - (u - 100) * .06));
    it('lets a road over a brow by degrees, by raising the ground beside it', () => {
      expect(sharpest(brow)).toBeCloseTo(.13, 5);
      const { y } = roundCrests(us, brow, [], .07);
      expect(sharpest(y)).toBeLessThan(.065); y.forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(brow[i]!); expect(v - brow[i]!).toBeLessThan(1.2); });
      expect([y[0], y[40]]).toEqual([brow[0], brow[40]]);
    });
    it('stays under what a rule keeps it under, and as it was where rounding is no help', () => {
      const held = roundCrests(us, brow, [{ from: 60, to: 200, max: 0 }, { from: 0, to: 55, max: 0 }], .07); expect(held.y).toEqual(brow);
      const part = roundCrests(us, brow, [{ from: 105, to: 200, max: 0 }], .07); expect(part.y.slice(20)).toEqual(brow.slice(20)); expect(sharpest(part.y)).toBeLessThanOrEqual(sharpest(brow));
      const smooth = us.map(u => 3 * Math.sin(u / 60)); expect(roundCrests(us, smooth, [], .07).y).toEqual(smooth);
    });
  });
});

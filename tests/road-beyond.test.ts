/** GEO-12, VIS-25: the highway goes on past the race's finish at Banff, and the wildlife overpasses span both directions. */
import { describe, expect, it } from 'vitest';
import { raceFinish } from '../src/race/legs';
import { coveredSpans, nearHighwayStructure, twinPortalBoxes, wildlifeOverpasses } from '../src/world/highway-structures';
import { FINISH_LINE_M, finishLine, roadBeyond } from '../src/world/road-beyond';
import { highwaySide, linkPlans } from '../src/world/road-links';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

describe('the end of the road at Banff', () => {
  it('goes on level and in line from the last metre of the race road, 400 m and more', async () => {
    const race = await raceWorld(), route = race.sections.at(-1)!.world.route, plan = roadBeyond(route)!;
    expect(linkPlans(route, route.length - 5, route.length)).toContain(plan);
    expect(race.sections.slice(0, -1).map(s => roadBeyond(s.world.route))).toEqual(race.sections.slice(0, -1).map(() => null));
    const [east, west] = plan.links as [typeof plan.links[0], typeof plan.links[0]], f = route.sample(route.length);
    for (const [link, side] of [[east, 1], [west, -1]] as const) {
      const near = link.rows.at(side > 0 ? 0 : -1)!, edge = highwaySide(route, route.length, side), lateral = (o: number) => (near.x + near.nx * o - f.x) * Math.cos(f.heading) - (near.z + near.nz * o - f.z) * Math.sin(f.heading);
      // The outside edge line and the pavement meet the race road's, in place and in height.
      expect(lateral(near.laneRight)).toBeCloseTo(edge.line, 1);
      expect(lateral(near.right)).toBeCloseTo(edge.paved, 1);
      expect(Math.abs(near.y + near.tilt * near.right - edge.height)).toBeLessThan(.03);
      expect(link.rows.at(-1)!.u).toBeGreaterThan(400);
      for (let i = 1; i < link.rows.length; i++) {
        const a = link.rows[i - 1]!, b = link.rows[i]!;
        expect(Math.abs(b.y - a.y) / 5).toBeLessThan(.06);
        expect(a.nx * b.nx + a.nz * b.nz, `turn at row ${i}`).toBeGreaterThan(Math.cos(.09));
      }
    }
  });

  it('paints the finish line where the race ends', async () => {
    const race = await raceWorld(), last = race.sections.at(-1)!, route = last.world.route;
    expect(last.offsetM + FINISH_LINE_M).toBeCloseTo(raceFinish().chainageM, 0);
    const squares = finishLine(route, [FINISH_LINE_M - 10, FINISH_LINE_M + 10], { x: 0, y: 0, z: 0 }, .02);
    expect(squares.length).toBeGreaterThan(10);
    expect(finishLine(route, [0, 100], { x: 0, y: 0, z: 0 }, .02)).toEqual([]);
  });
});

describe('wildlife overpasses near Banff', () => {
  it('cover both directions, each through its own arch', async () => {
    const race = await raceWorld(), route = race.sections.at(-1)!.world.route, spans = wildlifeOverpasses(route);
    expect(spans.map(([a]) => Math.round((a + race.sections.at(-1)!.offsetM) / 1000))).toEqual([882, 892, 920, 929]);
    expect(coveredSpans(route)).toEqual(spans);
    expect(tunnelSpans(route)).toEqual([]);
    for (const [a, b] of spans) {
      for (let s = a; s <= b; s += 5) expect(route.hasOppositeCarriageway(s)).toBe(true);
      const mid = route.sample((a + b) / 2);
      expect(nearHighwayStructure(route, mid.x, mid.z)).toBe(true);
    }
    for (const box of twinPortalBoxes(route)) expect(box.right - box.left).toBeGreaterThan(24);
    // The two-way tunnels of the canyon and Rogers Pass keep their single bore.
    expect(race.sections.slice(1, -1).flatMap(s => wildlifeOverpasses(s.world.route))).toEqual([]);
  });
});

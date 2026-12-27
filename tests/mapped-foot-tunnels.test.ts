import { expect, it } from 'vitest';
import { highwayBridgeAt, linkPlans, rowsInTheWay } from '../src/world/road-links';
import { raceWorld } from './support/ground-tiles';
import { highwayClearance } from './support/highway-clearance';

it('keeps a clear opening over each mapped foot tunnel', async () => {
  const race = await raceWorld();
  for (const [at, id] of [
    [4421, 'p54'],
    [14668, 'p11'],
    [93099, 'p104'],
    [168471, 'p90'],
    [436785, 'p10'],
    [451829, 'p7'],
    [457934, 'p0'],
    [498643, 'p8'],
    [556582, 'p4'],
    [660329, 'p1'],
    [890818, 'p4'],
    [900894, 'p9'],
    [902196, 'p8'],
  ] as const) {
    const section = race.sections.find(l => at >= l.startM && at < l.endM)!;
    const route = section.world.route, local = at - section.offsetM;
    const path = linkPlans(route, local - 40, local + 40).flatMap(p => p.links).find(l => l.spec.id === id);
    expect(highwayBridgeAt(route, local), String(at)).toBe(true);
    expect(path?.spec.kind, String(at)).toBe('path');
    expect(rowsInTheWay(route, path!)).toEqual([]);
    expect(path!.rows.some(r => Math.abs(r.s - local) < 10 && r.y < route.sample(r.s).y - 4.3)).toBe(true);
  }
}, 120_000);

it('keeps the westbound pavement clear at Rotary Trail West', async () => {
  const { metres, found } = await highwayClearance(555633, 555813);
  expect(metres).toBeGreaterThan(175);
  expect(found).toEqual([]);
}, 180_000);

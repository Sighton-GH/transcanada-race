import { describe, expect, it } from 'vitest';
import { startGridSlots } from '../src/ai/start-grid';
import { buildFerryTerminal, ferryBoxes, ferryLot, ferryPaint, ferrySolids, START_LINE_M } from '../src/world/ferry-terminal';
import { ThingBuilder } from '../src/world/land-things';
import { frameAt } from '../src/world/interchanges';
import { raceWorld } from './support/ground-tiles';

describe('G03/G10 Horseshoe Bay', () => {
  it('leaves the grid free and paints each bracket in its own lane', async () => {
    const race = await raceWorld(), route = race.sections[0]!.world.route;
    const slots = startGridSlots(route, 0), paint = ferryPaint(route, [0, 500], { x: 0, y: 0, z: 0 }, 0);
    expect(slots[0]!.chainageM + 5).toBe(START_LINE_M);
    const solids = ferrySolids(race.route);
    expect(solids.length).toBeGreaterThan(30);
    for (const slot of slots) {
      const f = frameAt(route, slot.chainageM + 2.9), x = f.x + f.nx * slot.lateralM, z = f.z + f.nz * slot.lateralM;
      expect(paint.some(p => {
        const { left, right } = p.rows[0]!;
        return Math.hypot((left[0] + right[0]) / 2 - x, (left[2] + right[2]) / 2 - z) < .05;
      })).toBe(true);
    }
    const booth = ferryBoxes(route).find(b => b.name === 'booth-0')!;
    const at = route.frame.transformTo(race.route.frame).point({ x: booth.x, y: booth.y + booth.high / 2, z: booth.z });
    expect(solids.find(s => s.name === 'ferry-booth-0')!.center.x).toBeCloseTo(at.x, 6);
    for (let s = 0; s <= 450; s++) {
      const p = race.route.sample(s);
      for (const b of solids) {
        const dx = p.x - b.center.x, dz = p.z - b.center.z, c = Math.cos(b.headingRad), n = Math.sin(b.headingRad);
        if (Math.abs(dx * n + dz * c) < b.halfExtents.z + 1)
          expect(Math.abs(dx * c - dz * n), b.name).toBeGreaterThan(b.halfExtents.x + 1);
      }
    }
  }, 60000);
  it('keeps the berth, holding lanes and all obstacles on low settings', async () => {
    const race = await raceWorld(), route = race.sections[0]!.world.route, out = new ThingBuilder();
    expect(ferryLot(route)!.links[0]!.spec.lanes).toBe(11);
    expect(ferryLot(race.sections[1]!.world.route)).toBeNull();
    buildFerryTerminal(route, route.sample(0), out);
    const parts = out.finish(), core = parts.filter(p => p.key.startsWith('terminal'));
    expect(core).toHaveLength(1);
    expect(core[0]!.indices.length).toBeGreaterThan(ferrySolids(route).length * 24);
    expect(parts.some(p => p.small)).toBe(true);
    expect(ferryBoxes(route).some(b => b.name === 'car-deck')).toBe(true);
  }, 60000);
});

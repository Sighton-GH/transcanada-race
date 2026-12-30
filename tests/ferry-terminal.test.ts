import { describe, expect, it } from 'vitest';
import { startGridSlots } from '../src/ai/start-grid';
import { buildFerryTerminal, ferryBoxes, ferryLot, ferryPaint, ferrySolids, START_LINE_M } from '../src/world/ferry-terminal';
import { ThingBuilder } from '../src/world/land-things';
import { frameAt } from '../src/world/interchanges';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles, raceWorld } from './support/ground-tiles';

describe('G03/G10 Horseshoe Bay', () => {
  it('floats the ferry above the bed in the installed tile', async () => {
    const { race, tiles } = await drawnTiles([[0, 50]]), tile = tiles[0]!;
    const route = race.sections[0]!.world.route, move = route.frame.transformTo(race.route.frame);
    const terrain = new SurfaceSampler(tile.surfaces.filter(s => s.kind === 'terrain'), 16);
    const water = new SurfaceSampler(tile.surfaces.filter(s => s.kind === 'water-sea'), 16);
    const f = frameAt(route, 0);
    for (const along of [-235, -185, -135]) {
      const p = move.point({ x: f.x + along * f.tx - 43 * f.nx, z: f.z + along * f.tz - 43 * f.nz, y: f.y });
      const x = p.x - tile.anchor.x, z = p.z - tile.anchor.z;
      const sea = water.sampleHeight(x, z)!;
      expect(Number.isFinite(sea)).toBe(true);
      expect(terrain.sampleHeight(x, z)).toBeLessThan(sea - 1.5);
    }
  }, 120_000);

  it('stands the passenger building on the ground, not in the air over the falling bank', async () => {
    const { race, tiles } = await drawnTiles([[0, 50]]), tile = tiles[0]!, route = race.sections[0]!.world.route, move = route.frame.transformTo(race.route.frame);
    const ground = new SurfaceSampler(tile.surfaces.filter(s => s.kind === 'terrain'), 16), base = ferryBoxes(route).find(b => b.name === 'terminal-base')!, c = Math.cos(base.angle), s = Math.sin(base.angle);
    for (const u of [-.5, -.25, 0, .25, .5]) for (const v of [-.5, 0, .5]) {
      const p = move.point({ x: base.x + c * base.long * u - s * base.wide * v, y: base.y, z: base.z + s * base.long * u + c * base.wide * v });
      expect(p.y - tile.anchor.y).toBeLessThan(ground.sampleHeight(p.x - tile.anchor.x, p.z - tile.anchor.z)! - .3);
    }
  }, 120_000);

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

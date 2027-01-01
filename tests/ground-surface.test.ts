import { embankments } from './support/embankments';
import { beforeAll, describe, expect, it } from 'vitest';
import { CAP, cutRise, DECK, type EdgePair, fillFall, FLAT_END, FORMATION_M, GroundBodies, SUPPORT } from '../src/world/ground-bodies';
import { MeshHeights, NaturalGround } from '../src/world/natural-ground';
import { auditGround } from './support/ground-audit';
import { drawnTiles } from './support/ground-tiles';

/** Places that had holes, loose sheets or ground on the road, as the game's own installer builds them. */
const PLACES: ReadonlyArray<readonly [string, number, number]> = [
  ['exit 7: ramps, crossroad and a tile seam', 6600, 6700],
  ['ramp and adjacent embankment', 22_550, 22_650],
  ['Cassiar Tunnel portal', 25_050, 25_150],
  ['Kensington and Burnaby overpasses and ramps', 32_000, 32_100],
  ['a section join on a bend at Cache Creek', 364_100, 364_160],
  ['a lined tunnel in the Rockies', 701_760, 701_800],
  ['a cut far from the frame origin, where a hillside lay over the road', 832_750, 832_800],
];

describe('the drawn ground', () => {
  it.each(PLACES)('is closed and stays off the pavement at %s', async (_name, from, to) => {
    const { race, tiles } = await drawnTiles([[from, to]]);
    const at = tiles.filter(t => t.interval[1] > from && t.interval[0] < to);
    expect(at.length).toBeGreaterThan(0);
    for (const tile of at) {
      const audit = auditGround(race, tiles, tile, { reachM: 400 }), where = `${tile.id}: ${audit.worst.join('; ')}`;
      expect(audit.probes).toBeGreaterThan(10_000);
      expect(audit.uncovered, where).toBe(0);
      expect(audit.overPavement, where).toBe(0);
      expect(audit.needles, where).toBeLessThan(3);
      expect(audit.flatM2, where).toBe(0);
      // Ends of verges, a few decimetres high. Before the ground was one surface this was 1-6 km a tile.
      expect(audit.openEdgeM, where).toBeLessThan(150);
      expect(audit.terrainTriangles).toBeLessThan(60_000);
    }
  }, 60_000);
});

describe('what a road asks of the ground', () => {
  const row = (z: number, y = 0, half = 6): EdgePair => ({ lx: -half, ly: y, lz: z, rx: half, ry: y, rz: z });
  it('lies on its formation, with a ditch, then a cut slope above and a fill slope below', () => {
    const bodies = new GroundBodies(); bodies.chain([row(0), row(50), row(100)], SUPPORT | CAP);
    expect(bodies.at(0, 50).foot).toBeCloseTo(-FORMATION_M, 6);
    for (const d of [2, 5, 10, 20, 40]) {
      const r = bodies.at(6 + d, 50);
      expect(r.foot).toBe(Infinity);
      expect(r.cap).toBeCloseTo(-FORMATION_M + cutRise(d), 6);
      expect(r.support).toBeCloseTo(-FORMATION_M - fillFall(d), 6);
      expect(r.cap).toBeGreaterThanOrEqual(r.support);
    }
    // Never above the pavement beside its edge.
    expect(bodies.at(6 + 5.6, 50).cap).toBeLessThan(0);
  });
  it('asks nothing beyond a tunnel mouth, from any of its segments', () => {
    const bodies = new GroundBodies(); bodies.chain([row(0), row(12), row(24), row(36)], SUPPORT | CAP | FLAT_END);
    expect(bodies.at(0, 35).foot).toBeLessThan(0);
    expect(bodies.at(0, 37)).toMatchObject({ foot: Infinity, cap: Infinity, support: -Infinity });
  });
  it('keeps the ground clear of a deck without holding it up', () => {
    const bodies = new GroundBodies(); bodies.chain([row(0, 8), row(30, 8)], DECK, 2);
    const r = bodies.at(0, 15);
    expect(r.hardCap).toBeCloseTo(6, 6); expect(r.support).toBe(-Infinity); expect(r.foot).toBe(Infinity);
  });
});

it('carries the land on past the surveyed strip without a step or a level slab', () => {
  const mesh = { positions: [0, 10, 0, 100, 20, 0, 0, 10, 100, 100, 20, 100], indices: [0, 2, 1, 1, 2, 3], anchor: { x: 0, y: 0, z: 0 } };
  const land = new NaturalGround(new MeshHeights(mesh), mesh, []);
  expect(land.at(50, 50)!.fromSurvey).toBe(0);
  expect(Math.abs(land.at(99.9, 50)!.height - land.at(100.1, 50)!.height)).toBeLessThan(.3);
  const beyond = [0, 1, 2, 3, 4, 5].map(k => land.at(220 + k * 40, 50)!.height);
  expect(Math.max(...beyond) - Math.min(...beyond)).toBeGreaterThan(.5);
});

describe('return walls at the mapped lake bed',()=>{
  let prepared:Awaited<ReturnType<typeof drawnTiles>>;
  // The real tile installer may take longer than a geometry assertion
  // on a cold software runner. Preserve its bounded streaming setup
  // without giving the wall-foundation test an inflated deadline.
  beforeAll(async()=>{prepared=await drawnTiles([[511_800,512_000]]);},120000);
  it('keeps the return walls founded after the mapped lake bed is lowered', async () => {
    const {walls, faults} = await embankments(511_800, 512_000, prepared);
    expect(walls).toBeGreaterThanOrEqual(2);
    expect(faults.filter(f => f.what === 'hangs')).toEqual([]);
  });
});

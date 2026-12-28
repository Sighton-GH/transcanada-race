import { expect, it } from 'vitest';
import { canyon } from '../src/world/generated/canyon-structures';
import { CAP, GroundBodies, SUPPORT } from '../src/world/ground-bodies';
import { auditGround } from './support/ground-audit';
import { drawnTiles, raceWorld } from './support/ground-tiles';

it('gives a rock cut its ditch, its toe and a steep face, on the left alone', () => {
  const rows = [0, 50, 100].map(z => ({ lx: -5, ly: 0, lz: z, rx: 5, ry: 0, rz: z })), cut = { toe: 10, ditch: 10, share: 1 };
  const bodies = new GroundBodies(), plain = new GroundBodies(); bodies.chain(rows, SUPPORT | CAP, 0, [cut, cut, cut]); plain.chain(rows, SUPPORT | CAP);
  const left = (d: number) => bodies.at(-5 - d, 50).cap;
  expect(left(5)).toBeCloseTo(-1.4, 5); expect(left(10)).toBeCloseTo(-.35, 5);
  // Two metres and more up for each metre back.
  expect(left(19) - left(10)).toBeCloseTo(20, 5);
  for (const d of [2, 8, 15, 30]) expect(bodies.at(5 + d, 50).cap).toBeCloseTo(plain.at(5 + d, 50).cap, 6);
  // Towards its end it goes over into an ordinary slope.
  const ends = new GroundBodies(); ends.chain(rows, SUPPORT | CAP, 0, [cut, { ...cut, share: .5 }, undefined]);
  expect(ends.at(-24, 50).cap).toBeCloseTo((bodies.at(-24, 50).cap + plain.at(-24, 50).cap) / 2, 5); expect(ends.at(-24, 99.99).cap).toBeCloseTo(plain.at(-24, 99.99).cap, 1);
});
/** The cuts were a sheet of their own over the land: earth lay twice there, and half a metre of it over the shoulder beside the viaducts. */
it('is one ground with the land beside the viaducts of the Kicking Horse Canyon', async () => {
  const { sections } = await raceWorld(), start = sections.at(-1)!;
  for (const face of canyon.faces.slice(0, 3)) {
    const at = start.startM + (face.from + face.to) / 2, { race, tiles } = await drawnTiles([[at - 5, at + 5]]), tile = tiles.find(t => t.interval[0] <= at && t.interval[1] > at)!;
    const audit = auditGround(race, tiles, tile, { reachM: 400 }), where = `${tile.id}: ${audit.worst.join('; ')}`;
    expect(audit.overPavement, where).toBe(0);
    expect(audit.doubled, where).toBeLessThan(120);
    expect(audit.uncovered, where).toBe(0);
  }
}, 120_000);

import { expect, it } from 'vitest';
import { THINGS, LAND } from '../src/world/land-classes';
import { siteGround } from '../src/world/civic-fittings';
import { groundOf, sportsGrounds } from '../src/world/sports-grounds';
import { ThingBuilder, type ThingsInput } from '../src/world/land-things';

it('keeps industries off grass', () => expect(siteGround(THINGS.mill, LAND.lawn)).toBe(false));
it('fits recreation to public lawns', () => expect(siteGround(THINGS.play, LAND.lawn)).toBe(true));
it('keeps works off railway tracks', () => expect(siteGround(THINGS.plant, LAND.rail)).toBe(false));

const outline = (ring: [number, number][], turn: number) => { const c = Math.cos(turn), s = Math.sin(turn), at = ring.map(([u, v]) => [300 + u * c - v * s, 300 + u * s + v * c] as const); return { edges: Float64Array.from(at.flatMap((p, i) => [...p, ...at[(i + 1) % at.length]!])), bearing: ((turn % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) }; };
const box = (l: number, w: number): [number, number][] => [[-l / 2, -w / 2], [l / 2, -w / 2], [l / 2, w / 2], [-l / 2, w / 2]];
const sector: [number, number][] = [[0, 0], ...Array.from({ length: 10 }, (_, i): [number, number] => [Math.cos(i / 9 * Math.PI / 2) * 80, Math.sin(i / 9 * Math.PI / 2) * 80])];

it.each([0, .5, 1.3, 2.4, 4])('tells a field, a court and a ball diamond by their outlines, turned by %s', turn => {
  expect(groundOf(outline(box(100, 64), turn))).toMatchObject({ kind: 'field', long: expect.closeTo(100, 0), wide: expect.closeTo(64, 0) });
  expect(groundOf(outline(box(34, 17), turn))).toMatchObject({ kind: 'court' });
  const ball = groundOf(outline(sector, turn))!; expect(ball.kind).toBe('diamond'); expect(Math.hypot(ball.x - 300, ball.z - 300)).toBeLessThan(16);
  // Along the middle of the quarter circle.
  expect(Math.cos(ball.turn - turn - Math.PI / 4)).toBeGreaterThan(.99);
  expect(groundOf(outline(box(12, 6), turn))).toBeNull(); expect(groundOf(outline(box(400, 90), turn))).toBeNull();
});

function draw(ring: [number, number][], turn: number, ground: (x: number, z: number) => number, open = true) {
  const area = outline(ring, turn), xs = [...area.edges].filter((_, i) => i % 2 === 0), zs = [...area.edges].filter((_, i) => i % 2), out = new ThingBuilder();
  const input = { cells: [{ x: 0, z: 0, areas: [{ ...area, kind: LAND.pitch, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }] }], anchor: { x: 0, y: 0, z: 0 }, bounds: { x0: 0, x1: 600, z0: 0, z1: 600 }, use: { at: () => LAND.pitch }, sampler: { sampleHeight: ground }, beyondVerge: () => 80, taken: () => !open, built: () => false } as unknown as ThingsInput;
  sportsGrounds(input, out); return { parts: out.finish(), solids: out.standing };
}
it('stands its goals, nets and fences on the ground, solid, and level with it on a slope', () => {
  for (const [ring, posts] of [[box(100, 64), 4], [box(34, 17), 2], [box(28, 18), 2], [sector, 4]] as const) for (const slope of [0, .02]) {
    const { parts, solids } = draw(ring as [number, number][], .7, x => (x - 300) * slope); expect(solids.length / 8).toBe(posts);
    for (let i = 0; i < solids.length; i += 8) expect(solids[i + 1]!).toBeCloseTo((solids[i]! - 300) * slope, 4);
    let low = Infinity, tris = 0; for (const part of parts) { tris += part.indices.length / 3; for (let i = 0; i < part.positions.length; i += 3) low = Math.min(low, part.positions[i + 1]! - (part.positions[i]! - 300) * slope); }
    expect(low).toBeGreaterThan(-.5); expect(tris).toBeLessThan(700);
  }
});
it('leaves them out where something else stands or the ground falls away', () => {
  expect(draw(box(100, 64), 0, () => 0, false).solids).toHaveLength(0); expect(draw(box(100, 64), 0, x => (x - 300) * .3).solids).toHaveLength(0);
});
it('shows its paint from above', () => {
  for (const { positions, normals, colours } of draw(sector, .7, () => 0).parts) for (let i = 0; i < positions.length / 3; i++) if (positions[i * 3 + 1]! < .05 && positions[i * 3 + 1]! > .03 && colours[i * 4 + 3] === 0) expect(normals[i * 4 + 1]!).toBeGreaterThan(100);
});

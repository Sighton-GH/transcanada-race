import { expect, it } from 'vitest';
import { clipAtJoin } from '../src/world/join-clip';
import { sectionMeeting } from '../src/world/section-meeting';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles, pilotSections, raceWorld } from './support/ground-tiles';

/** G03/G07: two map sections, each with its own survey, meet without a step, whichever of the two is laid first. */
it('G03/G07 gives both sides of every join the same line, height and level of water', async () => {
  const race = await raceWorld(), sections = pilotSections(race);
  for (let k = 1; k < sections.length; k++) {
    const a = sections[k - 1]!, b = sections[k]!, at = b.startM, over = a.route.frame.transformTo(b.route.frame);
    const from = sectionMeeting(a, b, a, race.route, a.route.frame.transformTo(race.route.frame)), to = sectionMeeting(a, b, b, race.route, b.route.frame.transformTo(race.route.frame));
    const end = a.route.sample(at - a.offsetM), start = b.route.sample(at - b.offsetM), away = over.point(end), grounds = [a, b].map(s => s.grading!.ground!);
    // At the join itself the second section is moved by the whole of its offset: the same place in its own frame.
    for (const d of [-700, -300, -90, 0, 90, 300, 700]) {
      const x = end.x + Math.cos(end.heading) * d, z = end.z - Math.sin(end.heading) * d, y = grounds[0]!(x, z); if (y === undefined) continue;
      const p = over.point({ x, y: y + from.shift(x, z), z }); let q = { x: p.x, z: p.z };
      // Walk to the place whose moved position this is.
      for (let i = 0; i < 40; i++) { const l = to.line(q.x, q.z, p.y), dx = to.line(q.x + 1, q.z, p.y), dz = to.line(q.x, q.z + 1, p.y), a1 = dx.past - l.past, b1 = dz.past - l.past, c1 = dx.aside - l.aside, d1 = dz.aside - l.aside, det = a1 * d1 - b1 * c1, u = -l.past, v = d - l.aside; q = { x: q.x + (u * d1 - v * b1) / det, z: q.z + (v * a1 - u * c1) / det }; }
      const here = from.line(x, z, y), there = to.line(q.x, q.z, p.y), where = `join ${k}, ${d} m beside the road`;
      expect(Math.abs(here.past), where).toBeLessThan(.01); expect(here.near, where).toBe(there.near);
      const own = grounds[1]!(q.x, q.z); if (own === undefined || !here.near) continue;
      // The start of the second section is lifted onto the first by less than what is compared here.
      const lift = p.y - (own + to.shift(q.x, q.z)), offset = away.y - start.y;
      expect(Math.abs(lift - offset), where).toBeLessThan(.6 + Math.abs(d) * .012);
    }
  }
}, 60_000);

it('G03/G07 cuts a triangle on the line and lays the new edge on the ground beyond', () => {
  const meeting = { sharedM: 900, past: (x: number) => x, shift: () => 0, level: (_x: number, _z: number, h: number | undefined) => h, line: (x: number, z: number) => ({ past: x, aside: z, near: true }) };
  const mesh = { positions: Float32Array.of(-5, 3, 48, 5, 3, 40, 5, 3, 80, -5, 0, 0, 5, 0, 0, 5, 0, 9), indices: Uint32Array.of(0, 1, 2, 3, 4, 5) }, cut = clipAtJoin(mesh, { x: 0, y: 0, z: 0 }, meeting, (_x, z) => 7 + z / 100);
  const last = Array.from(cut.indices.slice(-3)); expect(last).toEqual([3, 4, 5]); // Under the road the two overlap.
  let area = 0;
  for (let i = 0; i < cut.indices.length - 3; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => cut.indices[i + k]! * 3), p = cut.positions; area += ((p[c! + 2]! - p[a! + 2]!) * (p[b!]! - p[a!]!) - (p[c!]! - p[a!]!) * (p[b! + 2]! - p[a! + 2]!)) / 2;
    for (const v of [a!, b!, c!]) { expect(p[v]!).toBeLessThanOrEqual(0); if (p[v] === 0) expect(p[v + 1]!).toBeCloseTo(7 + p[v + 2]! / 100, 4); }
  }
  // Half of each side is left, so a quarter of its 200 square metres, and it still faces the same way.
  expect(area).toBeCloseTo(50, 3);
});

it('G03/G07/G16 draws no step in land or river where the Fraser runs from one section into the next', async () => {
  const at = 171_274.73, { race, tiles } = await drawnTiles([[at - 20, at + 20]]), p = race.route.sample(at), ground = tiles.map(t => ({ t, land: new SurfaceSampler([t.ground!], 24), water: t.ground!.inland ? new SurfaceSampler([t.ground!.inland], 24) : undefined }));
  const top = (along: number, beside: number) => {
    const x = p.x + Math.sin(p.heading) * along + Math.cos(p.heading) * beside, z = p.z + Math.cos(p.heading) * along - Math.sin(p.heading) * beside;
    return Math.max(...ground.flatMap(({ t, land, water }) => [land, water].map(s => (s?.sampleHeight(x - t.anchor.x, z - t.anchor.z) ?? -Infinity) + t.anchor.y)));
  };
  let steps = 0, places = 0;
  for (let beside = -700; beside <= 700; beside += 10) { if (Math.abs(beside) < 40) continue; const a = top(-1.5, beside), b = top(1.5, beside); if (!Number.isFinite(a + b)) continue; places++; if (Math.abs(a - b) > 1.5) steps++; }
  expect(places).toBeGreaterThan(110); expect(steps).toBeLessThan(5);
}, 90_000);

import { expect, it } from 'vitest';
import { closeVergeEnds, vergeEnds } from '../src/world/verge-ends';

/** Flat ground 20 m wide at height 0, and a verge over part of it whose end stands .6 m in the air. */
const positions = [-10, 0, -10, 10, 0, -10, 10, 0, 10, -10, 0, 10, 0, 1, 0, 4, 0, 0, 0, 1, 3, 4, 0, 3];
const indices = [0, 2, 1, 0, 3, 2, 4, 6, 5, 5, 6, 7];
const ground = () => ({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices), uvs: Array.from({ length: 16 }, (_, i) => i / 16) });

it('G03 closes the open end of a verge with a face into the ground, seen from outside', () => {
  const ends = vergeEnds(ground(), []), all = [...positions, ...ends.positions]; expect(ends.indices.length).toBeGreaterThan(0); expect(ends.of).toHaveLength(ends.indices.length / 3); expect(ends.uvs).toHaveLength(ends.positions.length / 3 * 2);
  for (let f = 0; f < ends.indices.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map(k => ends.indices[f + k]! * 3).map(o => [all[o]!, all[o + 1]!, all[o + 2]!]) as [number[], number[], number[]];
    const u = b.map((n, k) => n - a[k]!), v = c.map((n, k) => n - a[k]!), n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const mid = [0, 1, 2].map(k => (a[k]! + b[k]! + c[k]!) / 3);
    // Away from the middle of the verge, and never downwards.
    expect(n[0]! * (mid[0]! - 2) + n[2]! * (mid[2]! - 1.5)).toBeGreaterThan(0); expect(n[1]!).toBeGreaterThanOrEqual(-1e-6);
  }
  // Down into the ground wherever the edge is over it.
  expect(Math.min(...ends.positions.filter((_, i) => i % 3 === 1))).toBeCloseTo(-.06, 5);
});
it('G03 puts no face on a pavement, and none beside a drop that takes a wall', () => {
  const road = { positions: [-12, .02, -12, 12, .02, -12, 12, .02, 12, -12, .02, 12], indices: [0, 2, 1, 0, 3, 2] };
  expect(vergeEnds(ground(), [road]).indices).toHaveLength(0);
  const high = ground(); for (const v of [4, 5, 6, 7]) high.positions[v * 3 + 1]! += 4;
  expect(vergeEnds(high, []).indices).toHaveLength(0);
});
it('G03 gives a face the cover of the verge it closes', () => {
  const made = ground(), tile = { mesh: { positions: made.positions, indices: made.indices, groundCover: { near: indices.slice(6), far: indices.slice(0, 6) } }, uvs: made.uvs };
  closeVergeEnds(tile, []); const { mesh } = tile, added = mesh.indices.length - indices.length;
  expect(added).toBeGreaterThan(0); expect(mesh.groundCover.near).toHaveLength(6 + added); expect(mesh.groundCover.far).toHaveLength(6); expect(tile.uvs).toHaveLength(mesh.positions.length / 3 * 2);
  expect(Math.max(...mesh.indices)).toBeLessThan(mesh.positions.length / 3);
});

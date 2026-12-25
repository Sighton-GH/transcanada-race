/** NFR-02, VIS-21: ground with fewer triangles lies where it lay, keeps its outline and the lines between its covers, and has no holes or folds. */
import { describe, expect, it } from 'vitest';
import { thinGround, thinTileGround } from '../src/world/ground-thinning';
import { SurfaceSampler } from '../src/world/surface-sampler';

const SIZE = 48, CELL = 4;
/** A field of 4 m cells: level, then a bank of 1 in 2, then waves. */
const height = (x: number) => x < 60 ? 0 : x < 120 ? (x - 60) / 2 : 30 + 3 * Math.sin((x - 120) / 9);
function field() {
  const positions = new Float32Array((SIZE + 1) ** 2 * 3), indices: number[] = [], at = (i: number, j: number) => i * (SIZE + 1) + j;
  for (let i = 0; i <= SIZE; i++) for (let j = 0; j <= SIZE; j++) positions.set([i * CELL, height(i * CELL), j * CELL], at(i, j) * 3);
  for (let i = 0; i < SIZE; i++) for (let j = 0; j < SIZE; j++) indices.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  return { positions, indices: Uint32Array.from(indices), kinds: Uint8Array.from({ length: indices.length / 3 }, (_, f) => Math.floor(f / 2) % SIZE < 20 ? 0 : 1) };
}
const area = (p: ArrayLike<number>, a: number, b: number, c: number) => ((p[b * 3]! - p[a * 3]!) * (p[c * 3 + 2]! - p[a * 3 + 2]!) - (p[b * 3 + 2]! - p[a * 3 + 2]!) * (p[c * 3]! - p[a * 3]!)) / 2;

describe('thinned ground', () => {
  const { positions, indices, kinds } = field(), thin = thinGround(positions, indices, kinds, () => .04);
  const placed = Float32Array.from([...thin.points].flatMap(v => [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]));

  it('has far fewer triangles where the ground is even, all facing up', () => {
    expect(thin.kinds.length).toBeLessThan(kinds.length * .5);
    let whole = 0; for (let i = 0; i < thin.indices.length; i += 3) { const a = area(placed, thin.indices[i]!, thin.indices[i + 1]!, thin.indices[i + 2]!); expect(a).toBeLessThan(0); whole -= a; }
    expect(whole).toBeCloseTo((SIZE * CELL) ** 2, 1);
  });

  it('lies within the height it was given of where it lay, everywhere', () => {
    const before = new SurfaceSampler([{ kind: 'terrain', positions, indices }] as never, 8), after = new SurfaceSampler([{ kind: 'terrain', positions: placed, indices: thin.indices }] as never, 8);
    let worst = 0;
    for (let x = .7; x < SIZE * CELL; x += 1.3) for (let z = .9; z < SIZE * CELL; z += 2.1) { const a = before.sample(x, z, -100, 100), b = after.sample(x, z, -100, 100); expect(b).toBeDefined(); worst = Math.max(worst, Math.abs(a!.height - b!.height)); }
    expect(worst).toBeLessThan(.08);
  });

  it('keeps every point of the outline and of the line between two covers', () => {
    const left = new Set(thin.points);
    for (let i = 0; i <= SIZE; i++) for (const v of [i * (SIZE + 1), i * (SIZE + 1) + SIZE, i, SIZE * (SIZE + 1) + i, i * (SIZE + 1) + 20]) expect(left.has(v)).toBe(true);
    const size = [0, 0]; thin.kinds.forEach((kind, f) => { size[kind]! -= area(placed, thin.indices[f * 3]!, thin.indices[f * 3 + 1]!, thin.indices[f * 3 + 2]!); });
    expect(size[0]).toBeCloseTo(SIZE * CELL * 20 * CELL, 1);
  });

  it("carries a tile's texture places and both layers of its cover along", () => {
    const uvs = Array.from({ length: positions.length / 3 * 2 }, (_, i) => i), hill: number[] = [], near: number[] = [];
    kinds.forEach((kind, f) => { const face = [indices[f * 3]!, indices[f * 3 + 1]!, indices[f * 3 + 2]!]; near.push(...face); if (kind) hill.push(...face); });
    const ground = { mesh: { positions, indices, groundCover: { hill, near } } as never, uvs } as Parameters<typeof thinTileGround>[0];
    thinTileGround(ground);
    const { mesh } = ground, cover = mesh.groundCover!;
    expect(cover.near!.length).toBe(mesh.indices.length); expect(cover.hill!.length).toBeLessThan(cover.near!.length); expect(cover.hill!.length).toBeGreaterThan(0);
    for (let v = 0; v < mesh.positions.length / 3; v++) { const from = Math.round(mesh.positions[v * 3]! / CELL) * (SIZE + 1) + Math.round(mesh.positions[v * 3 + 2]! / CELL); expect(ground.uvs[v * 2]).toBe(from * 2); }
  });
});

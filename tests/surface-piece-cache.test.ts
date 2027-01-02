import { expect, it, vi } from 'vitest';
import { surfacePieces } from '../src/app/surface-pieces';

it('reindexes shared vertices exactly without clearing the whole vertex table for every collider piece', () => {
  const positions = Float32Array.from([0, 1, 0, 2, 3, 4, 5, 6, 7, 9, 8, 7, 1, 3, 5]);
  const indices = Uint32Array.from([0, 1, 2, 2, 1, 3, 4, 2, 0, 1, 4, 3]);
  const fill = vi.spyOn(Int32Array.prototype, 'fill');
  try {
    const pieces = [...surfacePieces({ positions, indices }, 1)];
    expect(pieces).toHaveLength(4);
    const expanded = pieces.flatMap(piece => Array.from(piece.indices).flatMap(i => Array.from(piece.positions.subarray(i * 3, i * 3 + 3))));
    expect(expanded).toEqual(Array.from(indices).flatMap(i => Array.from(positions.subarray(i * 3, i * 3 + 3))));
    expect(fill.mock.calls.filter(([v]) => v === -1)).toHaveLength(1);
  } finally {
    fill.mockRestore();
  }
});

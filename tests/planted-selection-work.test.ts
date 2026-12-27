import { expect, it, vi } from 'vitest';
import { VegetationSelection } from '../src/render/vegetation-selection';

it('G16 skips distance ranking while all the trees fit, including after crossing a refresh boundary', () => {
  const points = Array.from({ length: 9000 }, (_, i) => ({ x: i, z: i % 3 }));
  const selected = new VegetationSelection(points), distance = vi.spyOn(Math, 'hypot');
  try {
    const first = selected.update({ x: 0, z: 0 }, 9000);
    const second = selected.update({ x: 40, z: 0 }, 9000);
    const calls = distance.mock.calls.length;
    expect(calls).toBe(1); // only the movement of the eye
    expect(first).toHaveLength(9000);
    expect(first![8999]).toBe(8999);
    expect(second).toBeNull();
  } finally { distance.mockRestore(); }
});

it('G15/G16 keeps the same nearest trees by source order, including ties and changing budgets', () => {
  const points = Array.from({ length: 800 }, (_, i) => ({ x: i % 97, z: i % 13 }));
  const selection = new VegetationSelection(points), original = points.map(p => ({ ...p }));
  for (const point of points) point.x = -1000;
  let previous: readonly number[] = [];
  for (let i = 0; i < 30; i++) {
    const eye = { x: i % 2 ? 92 : 3, z: i % 6 };
    const budget = [0, 150, 600, 17, 1000, 800][i % 6]!;
    const expected = original.map((p, j) => ({ j, d: Math.hypot(p.x - eye.x, p.z - eye.z) }))
      .sort((a, b) => a.d - b.d).slice(0, budget).map(p => p.j).sort((a, b) => a - b);
    previous = selection.update(eye, budget) ?? previous;
    expect(previous).toEqual(expected);
    expect(selection.count).toBe(expected.length);
  }
});

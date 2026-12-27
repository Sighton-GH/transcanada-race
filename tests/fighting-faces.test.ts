import { expect, it } from 'vitest';
import { fightingFaces, type Face } from './support/fighting-faces';

const face = (name: string, corners: Face['corners']): Face => ({ name, look: name, corners });

it('reports each overlap once across cells, including a small tilted triangle in either order', () => {
  const large = face('large', [[0, 0, 0], [2, 0, -2], [0, 2, -2]]);
  const small = face('small', [[0, 0, 0], [.5, 0, -.5], [0, .5, -.5]]);
  const tiny = face('tiny', [[0, 0, 0], [.01, 0, -.01], [0, .01, -.01]]);
  const area = Math.sqrt(3) / 8;
  for (const [a, b] of [[large, small], [small, large]] as const) {
    const options = { nearM: .001, leastM2: area - 1e-9, cellM: .125 };
    const hits = fightingFaces([a, tiny, b], options);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.names).toEqual([a.name, b.name]);
    expect(hits[0]!.areaM2).toBeCloseTo(area, 12);
    expect(fightingFaces([a, b], { ...options, leastM2: area + 1e-9 })).toEqual([]);
  }
});

it('keeps winding, double-sided and near-plane checks when a cell contains disjoint faces', () => {
  const a = face('a', [[0, 0, 0], [1, 0, 0], [0, 1, 0]]);
  const b = face('b', [[0, 0, .001], [0, 1, .001], [1, 0, .001]]);
  const c = face('c', [[2, 2, 0], [3, 2, 0], [2, 3, 0]]);
  const options = { nearM: .001, leastM2: .01, cellM: 8 };
  expect(fightingFaces([a, b, c], options)).toEqual([]);
  const faces = [a, { ...b, bothSides: true }, c];
  expect(fightingFaces(faces, options).map(f => f.names)).toEqual([['a', 'b']]);
  expect(fightingFaces(faces, { ...options, nearM: .0009 })).toEqual([]);
});

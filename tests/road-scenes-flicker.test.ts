import { describe, expect, it } from 'vitest';
import { PALETTE_COLUMNS, PALETTE_ROWS, SWATCH_NAMES } from '../src/render/scene-shapes';
import { fightingFaces, type Face } from './support/fighting-faces';
import { buildModel, MODELS, modelName } from './support/road-scene-models';

describe('no two faces of a road scene lie in each other and flicker', () => {
  it.each(MODELS.map(m => [modelName(m), m] as const))('%s', (_, model) => {
    // A heap's stones and crushed sheet metal cross at odd angles; what they share there is smaller than a hand, and inside.
    const rough = model.kind === 'earth' || model.kind === 'crashed-truck' || model.kind === 'car' && model.hit !== 'none';
    for (const detail of [0, 1, 2]) for (const seed of rough ? [12345, 12346] : [12345]) {
      const s = buildModel(model, detail, seed), at = (i: number) => s.positions.slice(i * 3, i * 3 + 3) as unknown as readonly [number, number, number], faces: Face[] = [];
      const swatch = (i: number) => SWATCH_NAMES[Math.floor(s.uvs[i * 2]! * PALETTE_COLUMNS) + Math.floor(s.uvs[i * 2 + 1]! * PALETTE_ROWS) * PALETTE_COLUMNS]!;
      for (const list of [s.indices, s.coarse]) for (let i = 0; i < list.length; i += 3) { const look = swatch(list[i]!); faces.push({ corners: [at(list[i]!), at(list[i + 1]!), at(list[i + 2]!)], look, name: look }); }
      for (const { face, corners: [a, b, c, d] } of s.panels) faces.push({ corners: [a, b, c], look: face, name: face }, { corners: [a, c, d], look: face, name: face });
      expect(fightingFaces(faces, { nearM: .002, leastM2: rough ? .007 : .001, cellM: .1 }), `level ${detail}, seed ${seed}`).toEqual([]);
    }
  });
});

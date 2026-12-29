import { expect, it } from 'vitest';
import { field, dwelling } from '../src/world/styles/warm';
it('caps field geometry', () => expect(field('grass', 500, 500).triangles).toBeLessThanOrEqual(6144));
it('adds supporting posts for a raised floor', () => expect(dwelling('stilt', 1, 'wet').boxes.some(b => b[0] === 'post' && b[2] < 2)).toBe(true));
import { library, foliage } from '../scripts/map-maker/warm.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
it('ships only selected climate models and resolves fallback trees', () => {
  const m = madeUp('town');
  m.styles = [{ plants: [{ kinds: { banana: 1 } }], crops: { rice: 1 }, buildings: [{ shapes: { stilt: 1 } }] }];
  expect(Object.keys(library(m.styles[0])!).sort()).toEqual(['rice-field', 'stilt']);
  expect(foliage(m.styles[0])).toEqual({ 'bigleaf-maple': 1 });
});

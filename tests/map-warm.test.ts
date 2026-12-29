import { expect, it } from 'vitest';
import { field, dwelling } from '../src/world/styles/warm';
it('caps field geometry', () => expect(field('vegetables', 500, 500).triangles).toBeLessThanOrEqual(6144));
it('adds supporting posts for a raised floor', () => expect(dwelling('stilt', 1, 'wet').boxes.some(b => b[0] === 'post' && b[2] < 2)).toBe(true));
import { library, foliage } from '../scripts/map-maker/warm.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
it('ships only selected climate models and resolves fallback trees', () => {
  const m = madeUp('town');
  m.styles = [{ plants: [{ kinds: { banana: 1 } }], crops: { rice: 1 }, buildings: [{ shapes: { stilt: 1 } }] }];
  expect(Object.keys(library(m.styles[0])!).sort()).toEqual(['rice-field', 'stilt']);
  expect(foliage(m.styles[0])).toEqual({ 'bigleaf-maple': 1 });
});
import { planting } from '../scripts/map-maker/planting.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { legs } from '../scripts/map-maker/write-leg.ts';
it('publishes per-leg planting with mapped fallback heights', () => {
  const m = madeUp('short'), g = plain(m), d = design(m, g, choices('now')), p = legs(m, d, 'test');
  m.styles = [{ id: 'plain', plants: [{ cover: 'grassland', kinds: { acacia: 1 }, heightM: [3, 9] }] }];
  const v = planting(m, d, g, p)[p.spec.legs[0].routeId];
  expect(v.heightsM['bigleaf-maple']).toEqual([3, 9]);
  expect(v.stretches.at(-1)?.toM).toBe(d.stations.at(-1)?.s);
});

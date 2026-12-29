import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { junctions } from '../scripts/map-maker/cross/index.ts';
it.each(['a', 'b'])('separates motorways %s', mode => {
  const m = madeUp('motorways'), g = plain(m), d = design(m, g, choices('now'));
  const roads = junctions(m, d, g, mode);
  expect(d.crossings[0].how).toBe('ramps');
  expect(roads.features.filter(f => f.p.highway === 'motorway_link')).toHaveLength(4);
});
import { clearance } from '../scripts/map-maker/cross/clearance.ts';
it('detects an overpass with absent heights', () => {
  const m = madeUp('motorways'), g = plain(m), d = design(m, g, choices('now'));
  expect(clearance(m, d)).toHaveLength(1);
  expect(clearance(junctions(m, d, g, 'a'), d)).toHaveLength(0);
});

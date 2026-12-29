import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
it('spans both river crossings', () => {
  const m = madeUp('valley');
  expect(design(m, plain(m)).structures.filter(s => s.over === 'water')).toHaveLength(2);
});

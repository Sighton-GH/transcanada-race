import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it.each(['a', 'b'])('spans both river crossings %s', support => {
  const m = madeUp('valley');
  expect(design(m, plain(m), { ...choices('now'), support }).structures.filter(s => s.over === 'water')).toHaveLength(2);
});

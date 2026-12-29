import { it, expect } from 'vitest';
import { signPlan } from '../scripts/map-maker/signs.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { legs } from '../scripts/map-maker/write-leg.ts';
it('puts kilometre and speed faces on the route', () => {
  const m = madeUp(), d = design(m, plain(m), choices('now')), s = signPlan(m, d, legs(m, d, 'test'));
  const faces = Object.values(s.signs)[0].signs.flatMap(v => v.faces);
  expect(faces.some(f => f.kind === 'speed')).toBe(true);
  expect(faces.some(f => f.kind === 'km-post' && f.km === 2)).toBe(true);
});

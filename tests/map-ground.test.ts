import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { ground } from '../scripts/map-maker/ground/index.ts';
it.each(['a', 'b', 'c', 'd'])('holds samples and repeats %s', mode => {
  const g = ground(madeUp('pass'), mode), h = g.height(18, 55);
  expect(g.height(0, 0)).toBeCloseTo(120);
  expect(g.height(18, 55)).toBe(h);
});
import { hermite } from '../scripts/map-maker/ground/e.ts';
it('never overshoots a surveyed peak', () => {
  for (let i = 0; i <= 100; i++) {
    const h = hermite(10, 42, 15, 9, i / 100);
    expect(h).toBeGreaterThanOrEqual(15);
    expect(h).toBeLessThanOrEqual(42);
  }
});
import { preservation } from '../scripts/map-maker/ground/retention.ts';
it.each(['now', 'a', 'b', 'c', 'd', 'e'])('records river fall in %s', mode => {
  const m = madeUp('valley');
  expect(preservation(m, ground(m, mode)).rivers[0].id).toBe('water');
});

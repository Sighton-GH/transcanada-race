import { expect, it } from 'vitest';
import { inside } from '../scripts/map-maker/geometry.ts';
import type { XY } from '../scripts/map-maker/types.ts';
it('finds what lies inside a long outline as it does for a short one', () => {
  const ring = Array.from({ length: 400 }, (_, i): XY => [Math.cos(i / 200 * Math.PI) * (100 + 30 * Math.sin(i / 7)), Math.sin(i / 200 * Math.PI) * (100 + 30 * Math.sin(i / 7))]);
  const slow = ([x, y]: XY) => ring.reduce((yes, [a, b], i) => {
    const [c, d] = ring[(i + 399) % 400];
    return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !yes : yes;
  }, false);
  for (let i = 0; i < 5000; i++) {
    const p: XY = [i % 71 * 4 - 140, Math.floor(i / 71) * 4 - 140];
    expect(inside(p, ring)).toBe(slow(p));
  }
});

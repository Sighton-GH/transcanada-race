import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { legs } from '../scripts/map-maker/write-leg.ts';
import { writePackage } from '../scripts/map-maker/write-package.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it.each(['short', 'long'])('shares endpoints and samples %s densely', name => {
  const m = madeUp(name), g = plain(m), d = design(m, g, choices('now')), plan = legs(m, d, 'test');
  plan.parts.forEach((a, i) => {
    if (i)
      expect(a[0]).toBe(plan.parts[i - 1].at(-1));
    expect(a.every((q, j) => !j || q.s - a[j - 1].s <= 12)).toBe(true);
  });
  if (name === 'short') {
    const files = new Map();
    writePackage(plan, g, (k, v) => files.set(k, v));
    expect(files.has('test/part-1/world/route.json')).toBe(true);
  }
});
import { easeCentreline } from '../src/world/centreline-easing';
it('bounds the second easing on a bend', () => {
  const m = madeUp('town'), g = plain(m), plan = legs(m, design(m, g, choices('now')), 'test');
  writePackage(plan, g, (path, data) => {
    if (path.endsWith('/route.json')) {
      const { points, origin } = JSON.parse(data.toString());
      expect(easeCentreline(points, origin).report.maxShiftM).toBeLessThanOrEqual(5.1);
    }
  });
});
import { gunzipSync } from 'node:zlib';
it.each(['a', 'b'])('writes left first and separates ground halves %s', mode => {
  const m = madeUp(), g = plain(m), plan = legs(m, design(m, g, choices('now')), 'test');
  writePackage(plan, g, (path, b) => {
    if (!path.endsWith('.bin'))
      return;
    const tile = JSON.parse(gunzipSync(b).toString()), [road, terrain] = tile.pilotSurfaces;
    expect(road.positions[2]).toBeGreaterThan(road.positions[5]);
    expect(road.indices.slice(0, 6)).toEqual([0, 2, 1, 1, 2, 3]);
    const half = terrain.positions.length / 6;
    expect(terrain.indices.slice(0, terrain.indices.length / 2).every((v: number) => v < half)).toBe(true);
  }, mode);
});

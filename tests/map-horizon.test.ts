import { expect, it } from 'vitest';
import { forward, pack } from '../scripts/map-maker/horizon.ts';
import { gunzipSync } from 'node:zlib';
it('places the map centre at zero', () => expect(forward(0, 0, { lat: 0, lon: 0 })).toEqual([0, 0]));
it('predicts a flat mountain tile', () => {
  const b = gunzipSync(pack(new Int32Array(257 ** 2).fill(7), new Uint8Array(257 ** 2)));
  expect(b[0]).toBe(14);
  expect(b.subarray(1).every(x => !x)).toBe(true);
});
import { unproject } from '../scripts/map-maker/projection.ts';
import { geodesicDistance } from '../src/world/geodesy.ts';
it.each([0, 15, 60, -35])('preserves metric scale at latitude %s', lat => {
  const o = { lat, lon: 12 }, p = unproject(120000, 45000, o), q = forward(p.lon, p.lat, o);
  expect(q[0]).toBeCloseTo(120000, 3);
  expect(q[1]).toBeCloseTo(45000, 3);
  expect(geodesicDistance(p, o)).toBeCloseTo(Math.hypot(...q), 2);
});
import { partition } from '../scripts/map-maker/workers.ts';
it('keeps descriptor order for uneven work partitions', () => {
  const e = { far: ['a', 'b', 'c'], near: ['a', 'b'], anchor: { lat: 0, lon: 0 }, mid: { e: 0, n: 0 } };
  const parts = Array.from({ length: 8 }, (_, i) => partition(e, i, 8));
  expect(parts.flatMap(p => p.far)).toEqual(e.far);
  expect(parts.flatMap(p => p.near)).toEqual(e.near);
});

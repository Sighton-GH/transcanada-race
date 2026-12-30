import { expect, it } from 'vitest';
import { audit } from '../scripts/map-maker/audit.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
it('finds an abrupt step and counts eight speed cases', () => {
  const m = madeUp(), g = plain(m), d = design(m, g);
  d.stations[20].z += 10;
  const result = audit(m, m, d, g);
  expect(result.faults.some(f => f.what.includes('Grade'))).toBe(true);
  expect(result.kinematicEstimates).toHaveLength(8);
});
import { newFaults, reference } from '../scripts/map-maker/verification.ts';
it('holds what the map check finds against Highway 1 by kind, size and number', () => {
  const f = (km: number, fault: string, size: number) => ({ leg: 'new', km, side: 'right', fault, size }), known = reference(Array.from({ length: 40 }, (_, i) => f(i, 'gap forward', 1 + i / 10)), 100);
  expect(known.kinds.gap).toEqual({ n: 40, dense: 11, most: 4.7 });
  expect(newFaults([f(1, 'gap reverse', 2)], 10, known)[0].level).toBe('note');
  expect(newFaults([f(1, 'gap reverse', 6)], 10, known)[0].level).toBe('stop');
  expect(newFaults([f(1, 'hole', .1)], 10, known)[0].level).toBe('stop');
  expect(newFaults(Array.from({ length: 11 }, (_, i) => f(i, 'gap', 1)), 10, known)[0].level).toBe('note');
  expect(newFaults(Array.from({ length: 12 }, (_, i) => f(i / 2, 'gap', 1)), 10, known)[0].level).toBe('stop');
});

import { expect, it } from 'vitest';
import { audit } from '../scripts/map-maker/audit.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it('finds an abrupt step and counts eight speed cases', () => {
  const m = madeUp(), g = plain(m), d = design(m, g, choices('now'));
  d.stations[20].z += 10;
  const result = audit(m, m, d, g);
  expect(result.faults.some(f => f.what.includes('Grade'))).toBe(true);
  expect(result.kinematicEstimates).toHaveLength(8);
});
import { newFaults } from '../scripts/map-maker/verification.ts';
it('does not exempt a similar fault on another leg', () => {
  const f = { leg: 'new', km: 2, side: 'R', fault: 'gap reverse', size: 4 };
  expect(newFaults([f], ['old|gap|R|2'])).toHaveLength(1);
  expect(newFaults([f], ['new|gap|R|2'])).toHaveLength(0);
});

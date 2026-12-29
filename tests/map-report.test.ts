import { expect, it } from 'vitest';
import { findings } from '../scripts/map-maker/report.ts';
it('names each kind of finding once, worst first, with its count', () => {
  const house = (i: number) => ({ level: 'made' as const, where: 'house-' + i, what: 'Overlaps house-' + (i + 1), why: 'Separate footprints' });
  const text = findings([...Array.from({ length: 9 }, (_, i) => house(i)), { level: 'stop', where: 'km 1', what: 'Grade 12', why: 'Too steep' }]);
  expect(text.filter(l => l.startsWith('- '))).toEqual([
    '- **Grade 12**: km 1. Too steep.', '- **Overlaps (9 times)**: house-0, house-1, house-2, house-3, house-4, house-5 and 3 more. Separate footprints.'
  ]);
});

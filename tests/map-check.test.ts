import { expect, it } from 'vitest';
import { cases, madeUp } from '../scripts/map-maker/made-up.ts';
import { checkMap } from '../scripts/map-maker/check-map.ts';
import { main } from '../scripts/map-maker/cli.ts';
it('loads the command', () => expect(typeof main).toBe('function'));
it.each(cases)('checks %s', name => expect(checkMap(madeUp(name)).counts.stop > 0).toBe(['loop', 'missing'].includes(name)));
it('reports a reversed north edge using independent heights', () => {
  const m = madeUp('plain');
  m.grids = [{ west: 0, north: 20, rows: 3, cols: 2, cell: 10, values: [0, 0, 10, 10, 20, 20] }];
  const f = m.features[0];
  f.path = [[0, 0], [0, 10], [0, 20]];
  f.p.heights = [0, 10, 20];
  expect(checkMap(m).notes.some(n => n.what.includes('Reversing'))).toBe(true);
});
it('reports unpaired crossing marks', () => {
  const m = madeUp();
  m.features.push({ layer: 'crossings', id: 'solo', p: { kind: 'over' }, shape: 'Point', path: [[25, 0]] });
  expect(checkMap(m).notes.some(n => n.where.includes('solo'))).toBe(true);
});
import { envelope } from '../scripts/map-maker/coverage.ts';
it('finds a missing shoulder beyond a surveyed centreline', () => {
  const m = madeUp('short'), g = m.grids[0];
  const f = m.features.find(f => f.layer === 'roads')!;
  const path: [
    number,
    number
  ][] = [[g.west, g.north + g.cell / 2], [g.west + g.cell, g.north + g.cell / 2]];
  expect(envelope(m, { ...f, path }).length).toBeGreaterThan(0);
});

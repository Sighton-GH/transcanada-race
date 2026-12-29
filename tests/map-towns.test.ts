import { it, expect } from 'vitest';
import { towns, overlap } from '../scripts/map-maker/towns/index.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { choices } from '../scripts/map-maker/trials.ts';
it.each(['a', 'b', 'c'])('makes clear plots %s', mode => {
  const m = madeUp('town'), g = plain(m), d = design(m, g, choices('now'));
  m.features = m.features.filter(f => f.layer !== 'buildings');
  const h = towns(m, g, d, mode).features.filter(f => f.layer === 'buildings');
  expect(h.length).toBeGreaterThan(0);
  expect(h.some((a, i) => h.slice(i + 1).some(b => overlap(a.path, b.path)))).toBe(false);
});
import { furniture } from '../scripts/map-maker/towns/furniture.ts';
it.each(['a', 'b'])('keeps lamps away from the road bed %s', mode => {
  const m = madeUp(), g = plain(m), d = design(m, g, choices('now'));
  m.features.push({ layer: 'streets', id: 'side', p: { kind: 'residential' }, shape: 'LineString', path: [[500, -600], [500, 600]] });
  const items = furniture(m, d, g, mode);
  expect(items.length).toBeGreaterThan(0);
  expect(items.every(i => i.path.every(q => Math.abs(q[1]) > 6))).toBe(true);
});

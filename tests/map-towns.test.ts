import { it, expect } from 'vitest';
import { towns } from '../scripts/map-maker/towns/index.ts';
import { box, inEachOther } from '../scripts/map-maker/towns/plots.ts';
import { ground } from '../scripts/map-maker/ground/index.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { choices } from '../scripts/map-maker/trials.ts';
const elm = (name: string, population: number, y = 0) => {
  const m = madeUp(name);
  m.features = m.features.filter(f => f.layer !== 'buildings' && f.layer !== 'places');
  m.features[0].p.class = 'national';
  m.features.push({ layer: 'places', id: 'elm', shape: 'Point', path: [[4000, y]], p: { kind: 'town', population, name: 'Elm' } });
  const g = ground(m), d = design(m, g, choices(''));
  return { m, g, d, out: towns(m, g, d) };
};
it('plans a town that the map only names, each house on its own dry plot off the pavement', () => {
  const { g, d, out } = elm('valley', 1500, 40), h = out.features.filter(f => f.layer === 'buildings'), streets = out.features.filter(f => f.layer === 'streets');
  expect(h.length).toBeGreaterThan(150);
  expect(streets.length).toBeGreaterThan(10);
  const boxes = h.map(f => box(f.path));
  for (const [i, a] of boxes.entries()) {
    expect(g.water!(a.x, a.y)).toBeUndefined();
    expect(Math.min(...d.stations.map(q => Math.hypot(q.e - a.x, q.n - a.y)))).toBeGreaterThan(d.stations[0].widthM / 2 + a.wide);
    for (const b of boxes.slice(i + 1))
      expect(inEachOther(a, b)?.depth ?? 0).toBeLessThan(.65);
  }
});
it('builds nothing on a slope too steep for streets, and says so', () => {
  const { d, out } = elm('cliff', 600, 120);
  expect(out.features.some(f => f.layer === 'buildings')).toBe(false);
  expect(d.notes.some(n => n.level === 'left-out' && n.what.includes('Elm'))).toBe(true);
});
it('keeps houses that touch, moves one off the street and leaves out one with no room', () => {
  const m = madeUp('plain'), g = plain(m), d = design(m, g, choices(''));
  const house = (id: string, x: number, y: number, w = 10, h = 8) => ({ id, layer: 'buildings', shape: 'Polygon', p: {}, path: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]] as [number, number][] });
  const street = (id: string, y: number, widthM: number) => ({ id, layer: 'streets', shape: 'LineString', p: { widthM }, path: [[900, y], [1300, y]] as [number, number][] });
  m.features.push(street('a', 100, 6), street('b', 300, 90), house('one', 1000, 110), house('two', 1009.8, 110), house('on', 1100, 101), house('lost', 1100, 296));
  const out = towns(m, g, d), at = (id: string) => out.features.find(f => f.id === id);
  expect(at('one')!.path).toEqual(m.features.find(f => f.id === 'one')!.path);
  expect(at('two')!.path).toEqual(m.features.find(f => f.id === 'two')!.path);
  expect(box(at('on')!.path).y - 100).toBeGreaterThan(7);
  expect(at('lost')).toBeUndefined();
  expect(d.notes.filter(n => n.where === 'lost')).toHaveLength(1);
});
import { furniture } from '../scripts/map-maker/towns/furniture.ts';
it.each(['a', 'b'])('keeps lamps away from the road bed %s', mode => {
  const m = madeUp(), g = plain(m), d = design(m, g, choices('now'));
  m.features.push({ layer: 'streets', id: 'side', p: { kind: 'residential' }, shape: 'LineString', path: [[500, -600], [500, 600]] });
  const items = furniture(m, d, g, mode);
  expect(items.length).toBeGreaterThan(0);
  expect(items.every(i => i.path.every(q => Math.abs(q[1]) > 6))).toBe(true);
});

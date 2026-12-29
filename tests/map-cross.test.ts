import { expect, it } from 'vitest';
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { ground } from '../scripts/map-maker/ground/index.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { junctions } from '../scripts/map-maker/cross/index.ts';
import { clearance } from '../scripts/map-maker/cross/clearance.ts';
import { dist } from '../scripts/map-maker/geometry.ts';
import type { Atlas, Feature, XY } from '../scripts/map-maker/types.ts';
const road = (id: string, path: XY[], p: Feature['p'], layer = 'streets'): Feature => ({ id, layer, shape: 'LineString', path, p });
function built(change: (m: Atlas) => void, name = 'plain') {
  const m = madeUp(name);
  change(m);
  const g = ground(m), d = design(m, g, choices(''));
  return { m, g, d, out: junctions(m, d, g) };
}
const ramps = (m: Atlas) => m.features.filter(f => f.p.highway === 'motorway_link');
const steepest = (f: Feature) => Math.max(...f.path.slice(1).map((p, i) => Math.abs(f.p.heights[i + 1] - f.p.heights[i]) / (dist(p, f.path[i]) || 1)));
it('joins two motorways with four wide turns and four loops, and no turn across the traffic', () => {
  const { d, out } = built(() => {}, 'motorways'), all = ramps(out), shape = (kind: string) => all.filter(f => f.p.layout === kind);
  expect(d.crossings[0].how).toBe('ramps');
  expect(shape('slip')).toHaveLength(4);
  expect(shape('loop')).toHaveLength(4);
  expect(clearance(out, d)).toHaveLength(0);
  expect(Math.max(...all.map(steepest))).toBeLessThan(.08);
  // Each begins or ends on a point of both roads, so that the game can tell where it belongs.
  const main = new Set(d.stations.map(q => q.e + ',' + q.n)), other = new Set(out.features.find(f => f.id === 'roads')!.path.map(String));
  for (const f of all) {
    const ends = [f.path[0], f.path.at(-1)!].map(String);
    expect(ends.filter(p => main.has(p))).toHaveLength(1);
    expect(ends.filter(p => other.has(p))).toHaveLength(1);
  }
});
it('leads each ramp the way people drive: off to the right before the bridge, on after it', () => {
  const { d, out } = built(m => m.features.push(road('town road', [[4000, -900], [4000, 900]], { kind: 'primary' })));
  const all = ramps(out), main = new Set(d.stations.map(q => q.e + ',' + q.n));
  expect(all).toHaveLength(4);
  // The road runs east: its own traffic keeps to the south, the other direction to the north.
  for (const f of all) {
    const leaves = main.has(String(f.path[0])), at = leaves ? f.path[0] : f.path.at(-1)!, far = leaves ? f.path.at(-1)! : f.path[0], east = far[1] < 0;
    expect(east ? at[0] < 4000 : at[0] > 4000).toBe(leaves);
  }
});
it('puts a loop where a lake fills one quarter', () => {
  const { out } = built(m => m.features.push(road('town road', [[4000, -900], [4000, 900]], { kind: 'primary' }), { id: 'lake', layer: 'water', shape: 'Polygon', p: { kind: 'lake', levelM: 29 }, path: [[3700, -20], [3960, -20], [3960, -200], [3700, -200], [3700, -20]] }));
  expect(ramps(out).map(f => f.p.layout).sort()).toEqual(['diagonal', 'diagonal', 'diagonal', 'loop']);
});
it('gives one farm lane in a row a bridge and leads the others to it, both halves of each', () => {
  const { d, out } = built(m => m.features.push(...[3000, 3300, 3650].map(x => road('lane ' + x, [[x, -400], [x, 400]], { kind: 'track' }))));
  expect(d.crossings.map(c => c.how)).toEqual(['under', 'ends', 'ends']);
  const ends = out.features.filter(f => f.id.includes('-access-'));
  expect(ends).toHaveLength(4);
  for (const f of ends) {
    // The nearer lane reaches the bridge road, the farther one the nearer lane.
    const next = f.id.startsWith('lane 3300') ? out.features.find(o => o.id === 'lane 3000')! : ends.find(o => o.id === f.id.replace('3650', '3300'))!;
    expect(next.path.map(String)).toContain(String(f.path.at(-1)));
    expect(f.path.every(p => Math.abs(p[1]) > 20)).toBe(true);
    expect(steepest(f)).toBeLessThan(.13);
  }
});
it('turns a street that runs almost along a motorway, and one that crosses it twice stays on its side', () => {
  const { d, out } = built(m => m.features.push(road('slant', [[2000, -200], [3500, 200]], { kind: 'residential' }), road('hook', [[5000, 300], [5000, -30], [5080, -30], [5080, 300]], { kind: 'residential' })));
  expect(d.crossings).toHaveLength(1);
  expect(d.crossings[0].angleDeg).toBeGreaterThan(80);
  expect(out.features.find(f => f.id === 'hook')!.path.every(p => p[1] > 20)).toBe(true);
});
it('keeps side roads gentle where they climb to a bridge', () => {
  const { out } = built(m => m.features.push(road('lane', [[3000, -400], [3000, 400]], { kind: 'residential' })));
  expect(steepest(out.features.find(f => f.id === 'lane')!)).toBeLessThan(.1);
});
it('detects an overpass with absent heights', () => {
  const { m, d } = built(() => {}, 'motorways');
  expect(clearance(m, d)).toHaveLength(1);
});

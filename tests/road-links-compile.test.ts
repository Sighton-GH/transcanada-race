import { expect, it } from 'vitest';
import { compileLinks, type MappedNode, type MappedWay } from '../scripts/road-links/compile';
import { linkPlans } from '../src/world/road-links';
import { registerRoadLinks } from '../src/world/road-link-data';
import { launch } from '../src/world/link-profile';
import { hopeDrive } from './support/hope-route';

/** G03/G19: mapped ways become ramps that leave and join the right carriageway, one crossroad and a bridge over the highway. */
it('G03/G19 compiles a mapped interchange into links the game can draw', () => {
  const route = hopeDrive(), ids = new Map<string, number>(), ways: MappedWay[] = [], nodes: MappedNode[] = [];
  // Set down where the two directions run side by side for more than two kilometres, as the made-up ones do.
  const AT = 2500;
  const point = ([s, d]: readonly [number, number]): [number, number, number] => { const p = route.sample(s + AT), g = route.frame.toGlobal({ x: p.x + Math.cos(p.heading) * d, y: 0, z: p.z - Math.sin(p.heading) * d }); return [g.lat, g.lon, p.y]; };
  const node = (at: readonly [number, number]) => { const key = at.join(); let id = ids.get(key); if (!id) ids.set(key, id = ids.size + 1); return id; };
  const way = (at: Array<readonly [number, number]>, tags: Record<string, string>) => ways.push({ id: ways.length + 1, tags, nodes: at.map(node), points: at.map(point) });
  const E = 8, W = -14, X = 65430, along = (from: number, to: number, d: number, step = 100) => Array.from({ length: Math.round(Math.abs(to - from) / step) + 1 }, (_, i) => [from + Math.sign(to - from) * i * step, d] as const);
  const motorway = { highway: 'motorway', ref: '1', oneway: 'yes', lanes: '2' }, ramp = { highway: 'motorway_link', oneway: 'yes' };
  way(along(64400, 65400, E), motorway); way(along(65400, 66600, E), motorway);
  way(along(66600, 65500, W), motorway); way(along(65500, 64400, W), motorway);
  // The crossroad, in five ways: its bridge, and the pieces the ramps meet.
  way([[X, -600], [X, -90]], { highway: 'secondary', name: 'Mount Lehman Road', lanes: '2' });
  way([[X, -90], [X, -30]], { highway: 'secondary', name: 'Mount Lehman Road', lanes: '3' });
  way([[X, -30], [X, 25]], { highway: 'secondary', name: 'Mount Lehman Road', lanes: '2', bridge: 'yes', layer: '1' });
  way([[X, 25], [X, 80]], { highway: 'secondary', name: 'Mount Lehman Road', lanes: '2' });
  way([[X, 80], [X, 500]], { highway: 'secondary', name: 'Mount Lehman Road', lanes: '2' });
  // Eastbound exit in two ways, eastbound entry; westbound exit, westbound entry; a fork off the eastbound exit.
  way([[64900, E], [65000, 14], [65150, 28], [65300, 55]], ramp); way([[65300, 55], [65380, 72], [X, 80]], ramp);
  way([[65300, 55], [65340, 95], [65360, 140]], ramp);
  way([[X, 80], [65480, 72], [65600, 40], [65750, 16], [65900, E]], ramp);
  way([[65900, W], [65750, -24], [65600, -50], [X, -90]], ramp);
  way([[X, -90], [65300, -60], [65150, -30], [65000, W]], ramp);
  // Not for the game: a ramp out of the median, a footpath that stays on one side, a road far away.
  way([[66000, E], [66100, 2], [66200, -2], [66300, -3]], { ...ramp, hov: 'designated' });
  way([[65100, 60], [65200, 65]], { highway: 'footway' }); way([[65000, 700], [65200, 900]], { highway: 'residential' });
  // A farm road that passes over a kilometre on.
  way([[66450, -200], [66450, 200]], { highway: 'unclassified', name: 'Farm Road', bridge: 'yes', layer: '1' });
  nodes.push({ id: node([64900, E]), tags: { highway: 'motorway_junction', ref: '83' } });

  const { groups, report } = compileLinks(route, { ways, nodes });
  const main = groups.find(g => g.exit === '83')!, by = (test: (l: typeof main.links[number]) => boolean) => main.links.filter(test);
  expect(groups).toHaveLength(2); expect(main.name).toBe('Mount Lehman Road');
  const roads = by(l => l.kind === 'road'); expect(roads).toHaveLength(1);
  const road = roads[0]!; expect(road).toMatchObject({ oneway: false, lanes: 2, level: 1 }); expect(road.bridges).toHaveLength(1);
  expect(by(l => l.leaves === 'with')).toHaveLength(1); expect(by(l => l.joins === 'with')).toHaveLength(1);
  expect(by(l => l.leaves === 'against')).toHaveLength(1); expect(by(l => l.joins === 'against')).toHaveLength(1);
  expect(by(l => l.leaves === 'with')[0]!.endsOn).toBe(road.id); expect(by(l => l.joins === 'with')[0]!.startsOn).toBe(road.id);
  // The fork starts on the exit it leaves, and nothing else is a ramp.
  const fork = by(l => l.kind === 'ramp' && !l.leaves && !l.joins); expect(fork).toHaveLength(1); expect(fork[0]!.startsOn).toBe(by(l => l.leaves === 'with')[0]!.id);
  expect(report.notes.join()).toMatch(/left-hand ramp/);
  const edges = main.edges[Math.floor(main.edges.length / 2)]!; expect(edges[2]).toBeCloseTo(E + 3.6, 0); expect(edges[1]).toBeCloseTo(W - 3.6, 0);

  registerRoadLinks({ routeId: route.id, licence: 'made up for tests', source: 'made up for tests', groups });
  const plan = linkPlans(route, 65000 + AT, 65600 + AT)[0]!; expect(plan.links).toHaveLength(main.links.length);
  for (const link of plan.links) { expect(link.grade).toBeLessThan(.12); for (const row of link.rows) expect(Number.isFinite(row.y + row.x + row.z + row.left + row.right)).toBe(true); }
});

/** G03/G06: a lane on land well below the highway is built until it can come down gently, not cut off where its class usually ends. */
it('G03/G06 builds a side road as far as it needs to come down gently', () => {
  const route = hopeDrive(), S = 67900, edge = 8;
  const at = (s: number, d: number) => { const p = route.sample(s), x = p.x + Math.cos(p.heading) * d, z = p.z - Math.sin(p.heading) * d; return { x, z, y: p.y }; };
  const compile = (drop: number) => {
    const point = (s: number, d: number): [number, number, number] => { const p = at(s, d), g = route.frame.toGlobal({ ...p, y: p.y - (d > 20 ? drop : 0) }); return [g.lat, g.lon, g.height]; };
    const ways: MappedWay[] = [
      { id: 1, tags: { highway: 'motorway', ref: '1', oneway: 'yes', lanes: '2' }, nodes: [1, 2, 3], points: [point(S - 600, edge), point(S, edge), point(S + 600, edge)] },
      { id: 2, tags: { highway: 'service', name: 'Bench Lane' }, nodes: [2, 4, 5, 6], points: [point(S, edge), point(S, 40), point(S, 150), point(S, 330)] }];
    const ground = (_x: number, _z: number, s: number) => route.frame.toGlobal(route.sample(s)).height - drop;
    const { groups } = compileLinks(route, { ways, nodes: [], ground }); return groups;
  };
  const length = (drop: number) => { const lane = compile(drop).flatMap(g => g.links).find(l => l.name === 'Bench Lane')!, p = lane.points.map(([lat, lon, height]) => route.frame.toLocal({ lat, lon, height })); return p.reduce((n, q, i) => i ? n + Math.hypot(q.x - p[i - 1]!.x, q.z - p[i - 1]!.z) : 0, 0); };
  const flat = length(0), low = length(6);
  expect(flat).toBeLessThan(50); expect(low).toBeGreaterThan(90); expect(low).toBeLessThan(130);
  // Land out of reach of any gentle road leaves the lane at its usual length: a longer one would only be a longer ramp.
  expect(length(60)).toBeLessThan(50);
  registerRoadLinks({ routeId: route.id, licence: 'made up for tests', source: 'made up for tests', groups: compile(6) });
  const lane = linkPlans(route, S - 200, S + 200).flatMap(g => g.links).find(l => l.spec.name === 'Bench Lane')!;
  expect(lane.grade).toBeLessThan(.115); expect(Math.max(launch(lane.rows, 100).worst, launch(lane.rows, 100, true).worst)).toBeLessThan(.3);
});

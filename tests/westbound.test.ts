import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { carriagewayMarkingLines } from '../src/render/road-markings';
import { BARRIER_MEDIAN_GAP_M, crossSection, oppositeCarriageway } from '../src/world/carriageway';
import { WEST } from '../src/world/generated/westbound';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';
import { corridorRow } from '../src/world/corridor-grading';
import { medianAt, oppositeAt } from '../src/world/medians';
import { ROAD_SURFACE_RISE_M, rowPoint } from '../src/world/road-surface';
import { easeCorridor, WorldRoute, type RoutePackage } from '../src/world/route';
import { registerJoinedRoute } from '../src/world/route-sections';
import { westboundAt, westboundProfile } from '../src/world/westbound';
import { HIGHWAY_1_LEGS } from '../src/race/generated/highway-1-legs';

const root = 'assets/geodata/hwy1-golden-banff/world/';
const file = JSON.parse(readFileSync(root + 'route-manifest.json', 'utf8'))
  .route.url.split('/')
  .pop();
const data: RoutePackage = JSON.parse(readFileSync(root + file, 'utf8'));
easeCorridor(data);
const route = new WorldRoute(data);
const offsetM = HIGHWAY_1_LEGS.legs.find((l) => l.id === 'golden-banff')!.joinOffsetM;

it('G02 gives the Bow Valley a westbound survey in either station system, tied in at both ends', () => {
  registerJoinedRoute('test-west', [{ routeId: route.id, offsetM, startM: offsetM, endM: offsetM + route.length }]);
  const { first, last } = WEST[route.id]!.find((r) => r.first < 882000 - offsetM && r.last > 935000 - offsetM)!;
  for (const s of [first, 928130 - offsetM, last]) {
    const p = westboundAt(route, s)!;
    expect(westboundProfile('test-west', s + offsetM)?.centreM).toBeCloseTo(p.centreM);
    if (s === first || s === last) {
      expect(p.centreM).toBeCloseTo(oppositeCarriageway(route.sample(s).width).centreM);
      expect(p.lift).toBeCloseTo(0);
      expect(westboundAt(route, s + (s === first ? -1 : 1))).toBeUndefined();
    } else expect(p.lift).toBeLessThan(-8);
  }
  const p = westboundAt(route, 927800 - offsetM)!, q = route.frame.toGlobal(p);
  expect(p.centreM).toBeCloseTo(-120.73, 1);
  expect(q.lat).toBeCloseTo(51.17033, 4);
  expect(q.lon).toBeCloseTo(-115.73045, 4);
  expect(westboundAt(route, 902700 - offsetM)?.structure).toBe('tunnel');
  expect(westboundAt(route, 933810 - offsetM)?.structure).toBe('bridge');
});

it('G02 lays both directions of every divided stretch on the map, from Vancouver to Banff', async () => {
  const world = await loadRaceWorld(raceWorldFetch());
  let own = 0, divided = 0;
  for (const section of world.sections) {
    const r = section.world.route, table = WEST[r.id] ?? [];
    for (const stretch of table) for (let s = stretch.first + 200; s <= stretch.last - 200; s += 250) {
      const p = westboundAt(r, s)!;
      // To the left of our own, apart by both inside shoulders and a barrier at the least, facing the same way.
      expect(p.gapM, `${r.id} ${s}`).toBeGreaterThanOrEqual(BARRIER_MEDIAN_GAP_M - 1e-9);
      expect(Math.cos(p.heading - r.sample(s).heading), `${r.id} ${s}`).toBeGreaterThan(.7);
      expect(Math.abs(p.grade), `${r.id} ${s}`).toBeLessThan(.13);
    }
    for (let s = 0; s < r.length; s += 100) if (r.hasOppositeCarriageway(s)) { divided++; if (westboundProfile(r.id, s)) own++; }
  }
  expect(own / divided).toBeGreaterThan(.95);
}, 120_000);

it('G03 ties pavement, paint and verge to the westbound width and height', () => {
  const s = 928130 - offsetM,
    sample = route.sample(s),
    p = westboundAt(route, s)!;
  const c = crossSection(sample.width),
    other = crossSection(p.width);
  expect(p.width).toBeGreaterThan(sample.width);
  expect(medianAt(route.id, s).barrier).toBe('none');
  expect(oppositeAt(route, s, sample.width).centreM).toBeCloseTo(p.centreM);
  const row = corridorRow(
    { route, interval: [s - 10, s + 10], anchor: { x: 0, y: 0, z: 0 }, opposite: () => true },
    rowPoint(sample, c.vergeLeftM, sample.y + 0.04),
    rowPoint(sample, c.vergeRightM, sample.y + 0.04),
    { chainage: s, sample },
  );
  const o = row.opposite!;
  expect(c.vergeLeftM - o.edge).toBeCloseTo(p.centreM - other.vergeRightM);
  expect(o.outerY).toBeCloseTo(p.y + ROAD_SURFACE_RISE_M - 0.02 * other.pavedRightM);
  const lines = carriagewayMarkingLines(
    [sample, route.sample(s + 10)],
    () => true,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (d) => westboundProfile(route.id, d),
  );
  const edge = lines.find((l) => l.mirrored && l.kind === 'edge')!.rows[0]!;
  expect(
    Math.hypot((edge.left[0] + edge.right[0]) / 2 - sample.x, (edge.left[2] + edge.right[2]) / 2 - sample.z),
  ).toBeCloseTo(-p.centreM + other.rightEdgeM);
});

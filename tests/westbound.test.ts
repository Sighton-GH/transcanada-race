import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { carriagewayMarkingLines } from '../src/render/road-markings';
import { crossSection, oppositeCarriageway } from '../src/world/carriageway';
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

it('G02 keeps the westbound survey within the pilot in either station system', () => {
  registerJoinedRoute('test-west', [{ routeId: route.id, offsetM, startM: offsetM, endM: offsetM + route.length }]);
  for (const station of [882000, 927800, 935000]) {
    const s = station - offsetM;
    const p = westboundAt(route, s)!;
    expect(westboundProfile('test-west', station)?.centreM).toBeCloseTo(p.centreM);
    if (station === 927800) {
      expect(p.centreM).toBeCloseTo(-120.73, 1);
      expect(p.lift).toBeLessThan(-8);
      const q = route.frame.toGlobal(p);
      expect(q.lat).toBeCloseTo(51.17033, 4);
      expect(q.lon).toBeCloseTo(-115.73045, 4);
    } else {
      expect(p.centreM).toBeCloseTo(oppositeCarriageway(route.sample(s).width).centreM);
      expect(p.lift).toBeCloseTo(0);
      expect(westboundAt(route, s + (station === 882000 ? -1 : 1))).toBeUndefined();
    }
  }
  expect(westboundAt(route, 902700 - offsetM)?.structure).toBe('tunnel');
  expect(westboundAt(route, 933810 - offsetM)?.structure).toBe('bridge');
});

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

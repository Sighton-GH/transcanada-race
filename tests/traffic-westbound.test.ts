import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Coaster, levelBeside, trafficProjection, trafficRoad, trafficSection } from '../src/ai/far-traffic';
import { PhysicalAgentCoordinator, routeFollowingControl } from '../src/ai/physical-agents';
import { DEFAULT_TRAFFIC_LANES, trySpawnTraffic } from '../src/ai/traffic';
import { WorldActorManager, validateWorldActors } from '../src/ai/world-actors';
import type { PhysicsWorld } from '../src/app/physics-world';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { migrateCanyonReplay, migrateCanyonSave, oldRoad } from '../src/world/canyon-migration';
import { easeCentreline } from '../src/world/centreline-easing';
import { JOIN_TURN_M } from '../src/world/route-sections';
import type { ReplayData } from '../src/race/replay';
import { carriagewayLayout, crossSection, oppositeCarriageway } from '../src/world/carriageway';
import { carriagewayEdge } from '../src/world/interchanges';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { easeCorridor, prepareHopeCorridor, WorldRoute, type RoutePackage } from '../src/world/route';
import { HOPE_HIGHWAY_1_CORRIDOR } from '../src/world/generated/hope-highway-1';
import { medianProfile } from '../src/world/medians';
import { levelAcross } from '../src/world/race-vertical';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { westboundAt } from '../src/world/westbound';
import { drawnTiles } from './support/ground-tiles';
import { placed } from './support/link-clearance';

const root = 'assets/geodata/hwy1-golden-banff/world/';
const file = JSON.parse(readFileSync(root + 'route-manifest.json', 'utf8')).route.url.split('/').pop();
const data: RoutePackage = JSON.parse(readFileSync(root + file, 'utf8'));
const source = new WorldRoute(data);
easeCorridor(data);
const route = new WorldRoute(data, source);
const fall = (s: number) => .02 + levelAcross(route, s, westboundAt(route, s)!.heading);
const level = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });

it('keeps oncoming vehicles in their own slow lane, with its heading and elevation, through physics handoffs', () => {
  // At the wide split by Banff, a third westbound lane opens independently of the eastbound lanes.
  const s = 121844, east = route.sample(s), west = westboundAt(route, s)!;
  expect(west.centreM).toBeLessThan(-100);
  expect(west.width).toBeGreaterThan(east.width);
  expect(trafficRoad(route, s, 1)).toEqual(east);
  const road = trafficRoad(route, s, -1), section = trafficSection(route, s, east.width);
  const slow = carriagewayLayout(west.width).laneCentresM[0]!, offset = section.centreM - slow;
  expect(Math.abs(offset)).toBeLessThan(40);
  const state = createVehicleState('traffic-sedan', {
    x: west.x - Math.cos(west.heading) * slow,
    // Level lies at a slant in the frame away from its origin, and the pavement falls 2% from there.
    y: west.y + .65 - fall(s) * slow,
    z: west.z + Math.sin(west.heading) * slow,
  });
  state.speedMps = 25;
  state.heading = west.heading + Math.PI;
  expect(road.y + levelBeside(route, s, offset, road.heading, road.width, -1) + .65).toBeCloseTo(state.position.y, 5);
  const at = trafficProjection(route, state, s + 2, 60, -1);
  expect(at.chainage).toBeCloseTo(s, 2);
  expect(at.lateral).toBeCloseTo(offset, 2);
  const control = routeFollowingControl(state, route, {
    progressM: s, direction: -1, targetSpeedMps: 26, laneOffsetM: offset,
    laneLimitsM: [section.pavedOuterM + 1, section.pavedInnerM - 1], endM: route.length,
  });
  expect(control.laneErrorM).toBeCloseTo(0, 3);
  const car = new Coaster(state, route, s, -1, 0, level);
  let end = s;
  for (let i = 0; i < 120; i++) end = car.move(state, offset, 1 / 120);
  expect(end).toBeLessThan(s - 15);
  const there = westboundAt(route, end)!;
  // Within a centimetre: with nobody near, a car reads the road every two metres and glides between, which costs a third less. Its
  // height is exact, so that it is set down on the road when it gets its body back.
  expect(Math.abs(state.position.x - (there.x - Math.cos(there.heading) * slow))).toBeLessThan(.01);
  expect(Math.abs(state.position.z - (there.z + Math.sin(there.heading) * slow))).toBeLessThan(.01);
  expect(state.position.y).toBeCloseTo(there.y + .65 - fall(end) * slow, 2);
});

it('ties the outside edge of a crossing to westbound pavement, with the original frames where one road carries both directions', () => {
  const s = 121844, west = westboundAt(route, s)!, edge = carriagewayEdge(route, s, 'against');
  const section = crossSection(west.width);
  expect(edge.line).toBeCloseTo(west.centreM - section.rightEdgeM, 2);
  expect(edge.height).toBeCloseTo(west.y + ROAD_SURFACE_RISE_M - .02 * section.pavedRightM, 2);
  for (const outside of [30000, 60000]) expect(trafficRoad(route, outside, -1)).toEqual(route.sample(outside));
});

it('spawns an oncoming civilian with a valid persistent lane and the measured separation from the race road', () => {
  const s = 121844, west = westboundAt(route, s)!;
  const campaign = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
  const physics = { state: createVehicleState('atlas-v16', route.sample(s)), maxAgents: 31, getAgent: () => undefined };
  const coordinator = new PhysicalAgentCoordinator(physics as unknown as PhysicsWorld, route);
  const manager = new WorldActorManager(coordinator, route);
  const routeMetadata = { id: route.id, hash: 'test', lengthM: route.length, availableLengthM: route.length, complete: true };
  trySpawnTraffic(campaign.traffic, DEFAULT_TRAFFIC_LANES[1]!, s, { playerProgressM: s, routeLengthM: route.length, availableLengthM: route.length });
  manager.openRoad(campaign, { routeMetadata, playerProgressM: s, elapsedS: 0 });
  validateWorldActors(campaign.worldActors);
  const actor = campaign.worldActors!.ground[0]!, state = actor.vehicle;
  expect(actor.direction).toBe(-1);
  expect(actor.laneLimitsM![0]).toBeLessThan(actor.laneOffsetM);
  expect(actor.laneLimitsM![1]).toBeGreaterThan(actor.laneOffsetM);
  const slow = carriagewayLayout(west.width).laneCentresM[0]!;
  expect(state.position.x).toBeCloseTo(west.x - Math.cos(west.heading) * slow, 4);
  expect(state.position.z).toBeCloseTo(west.z + Math.sin(west.heading) * slow, 4);
  expect(state.position.y).toBeCloseTo(west.y + ROAD_SURFACE_RISE_M - fall(s) * slow + getVehicleDefinition(state.definitionId).cogHeightM, 4);
});

it('moves legacy traffic and recorded patrols from the former mirrored road only once', () => {
  const s = 121844, west = westboundAt(route, s)!;
  const { points } = easeCentreline(source.data.points, source.data.origin, { denseStartM: JOIN_TURN_M + 10 });
  const old = new WorldRoute({ ...source.data, points, eased: true }).sample(s);
  const lane = oppositeCarriageway(old.width).centreM - carriagewayLayout(old.width).laneCentresM[0]!;
  const position = { x: old.x + Math.cos(old.heading) * lane, z: old.z - Math.sin(old.heading) * lane, y: old.y + .5 };
  const car = { ...position, heading: old.heading + Math.PI, id: 'police-1', actorKind: 'police' };
  const replay = { frames: [{ progressM: s, vehicles: [car] }] } as ReplayData;
  const campaign = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
  campaign.progressM = s;
  const vehicle = createVehicleState('atlas-v16', route.sample(s));
  const save = { schemaVersion: 1 as const, releaseId: 'legacy', datasetId: route.id, routeHash: 'test',
    vehicle, campaign, settingsRef: 'settings:v1', globalPosition: route.frame.toGlobal(vehicle.position) };
  const traffic = createVehicleState('traffic-sedan', position);
  const actor = { vehicle: traffic, progressM: s, direction: -1, laneOffsetM: lane };
  campaign.worldActors = { ground: [actor] } as typeof campaign.worldActors;
  for (let i = 0; i < 2; i++) {
    migrateCanyonSave(route, save);
    migrateCanyonReplay(route, replay);
    expect(Math.hypot(car.x - west.x, car.z - west.z)).toBeCloseTo(carriagewayLayout(west.width).laneCentresM[0]!, 1);
    expect(traffic.position.x).toBeCloseTo(car.x, 3);
    expect(traffic.position.z).toBeCloseTo(car.z, 3);
    expect(actor.laneOffsetM).toBeCloseTo(oppositeCarriageway(west.width).centreM - carriagewayLayout(west.width).laneCentresM[0]!, 2);
  }
});

it('moves an old drive between Vancouver and Hope, and the traffic round it, onto the two mapped roads', () => {
  const file = 'assets/geodata/hope-drive/world/route-b49a78331277f987.json';
  const packaged = new WorldRoute(JSON.parse(readFileSync(file, 'utf8')) as RoutePackage), moved = JSON.parse(readFileSync(file, 'utf8')) as RoutePackage;
  prepareHopeCorridor(moved); easeCorridor(moved);
  const road = new WorldRoute(moved, packaged), before = oldRoad(road, packaged);
  // A concrete median, a grass one 14 m wide, and the split near Laidlaw.
  for (const s of [60000, 125000, 145000]) {
    const was = before.sample(s), old = oppositeCarriageway(was.width, medianProfile(HOPE_HIGHWAY_1_CORRIDOR, s).gapM);
    const at = (lane: number) => ({ x: was.x + Math.cos(was.heading) * lane, y: was.y + .5, z: was.z - Math.sin(was.heading) * lane });
    const mine = createVehicleState('atlas-v16', at(1.8)), lane = old.centreM - carriagewayLayout(was.width).laneCentresM[0]!;
    const traffic = createVehicleState('traffic-sedan', at(lane)), campaign = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
    campaign.progressM = s; campaign.worldActors = { ground: [{ vehicle: traffic, progressM: s, direction: -1, laneOffsetM: lane }] } as unknown as typeof campaign.worldActors;
    migrateCanyonSave(road, { schemaVersion: 1, releaseId: 'legacy', datasetId: road.id, routeHash: 'test', vehicle: mine, campaign, settingsRef: 'settings:v1', globalPosition: road.frame.toGlobal(mine.position) });
    const here = road.project(mine.position.x, mine.position.z, s, 200), there = westboundAt(road, s)!;
    expect(here.lateral, `${s}`).toBeCloseTo(1.8, 1); expect(Math.abs(here.chainage - s), `${s}`).toBeLessThan(2);
    expect(mine.position.y - here.sample.y, `${s}`).toBeCloseTo(.5, 1);
    expect(Math.hypot(traffic.position.x - there.x, traffic.position.z - there.z), `${s}`).toBeCloseTo(carriagewayLayout(there.width).laneCentresM[0]!, 0);
  }
});

it('rides on the pavement that is drawn for the other direction, on both sides of its road, hundreds of kilometres from the frame\'s origin', async () => {
  const places = [45_900, 125_000, 499_000, 896_000], { race, tiles } = await drawnTiles(places.map(s => [s - 5, s + 5] as const)), road = race.route;
  const pavement = new SurfaceSampler(tiles.flatMap(t => t.surfaces.filter(s => s.kind === 'road').map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices }))), 8);
  for (const s of places) {
    const at = trafficRoad(road, s, -1), section = trafficSection(road, s, road.sample(s).width);
    for (const lateral of [section.pavedInnerM - 1, section.centreM, section.pavedOuterM + 1]) {
      const y = at.y + levelBeside(road, s, lateral, at.heading, at.width, -1), drawn = pavement.sample(at.x + Math.cos(at.heading) * lateral, at.z - Math.sin(at.heading) * lateral, y - 2, y + 2)?.height;
      expect(drawn, `${s} at ${lateral}`).toBeDefined(); expect(Math.abs(drawn! - y - ROAD_SURFACE_RISE_M), `${s} at ${lateral}`).toBeLessThan(.12);
    }
  }
}, 120_000);

it('stops a westbound driver behind a wreck in its own carriageway at Banff', async () => {
  const { queueLook, standsAt } = await import('../src/ai/chain');
  const s = 121844, section = trafficSection(route, s, route.sample(s).width), offset = section.centreM - carriagewayLayout(westboundAt(route, s)!.width).laneCentresM[0]!;
  const make = (id: string, progressM: number, speedMps: number) => {
    const road = trafficRoad(route, progressM, -1);
    const vehicle = createVehicleState('traffic-sedan', {
      x: road.x + Math.cos(road.heading) * offset, y: road.y + .54, z: road.z - Math.sin(road.heading) * offset,
    });
    vehicle.speedMps = speedMps; vehicle.heading = road.heading + Math.PI;
    return { id, progressM, direction: -1 as const, laneOffsetM: offset, targetSpeedMps: 30, initialTargetSpeedMps: 30, vehicle };
  };
  const me = make('traffic-1', s + 14, 1), wreck = { ...make('traffic-2', s, 0), incident: { time: 0 } };
  expect(standsAt(wreck as never, route)).toBeCloseTo(offset, 4);
  queueLook(me as never, [me, wreck] as never, route, { fog: 0, wetness: 0, temperatureC: 15 } as never, 5);
  expect(me.targetSpeedMps).toBeLessThan(1);
});

it('uses the westbound road’s own sight limits where the Banff carriageways diverge', async () => {
  const { scanRoad } = await import('../src/ai/chain');
  const expected = (s: number) => {
    const h = trafficRoad(route, s, -1);
    for (let d = 35; d < 350; d += 35) {
      const p = trafficRoad(route, s - d, -1);
      if (Math.cos(p.heading - h.heading) < .94 || p.grade - h.grade > .053) return d;
    }
    return 350;
  };
  const deviations: Array<{ station: number; expected: number; actual: number }> = [];
  for (let s = 121000; s <= 123000; s += 50) {
    const actual = scanRoad(route, s, -1, 350), want = expected(s);
    if (actual !== want) deviations.push({ station: s, expected: want, actual });
  }
  expect(deviations).toEqual([]);
});

it('checks overhead wire clearance above the mapped westbound roadway, not the eastbound road', async () => {
  const { lowWireBeside } = await import('../src/world/clear-of-pavement');
  const { highwaySide } = await import('../src/world/road-links');
  let checked = 0;
  for (let s = 120000; s <= 124000; s += 50) {
    const west = westboundAt(route, s);
    if (!west || west.gapM < 40 || west.structure === 'tunnel') continue;
    const edge = highwaySide(route, s, -1), y = edge.height + .02 * (west.centreM - edge.paved);
    if (Math.abs(y - highwaySide(route, s, 1).height) < 3) continue;
    const low = lowWireBeside(route, () => ({ chainage: s, lateral: west.centreM }));
    expect(low(west.x, y + 4.5, west.z), 'site ' + s).toBe(true);
    expect(low(west.x, y + 5.5, west.z), 'site ' + s).toBe(false);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});

it('keeps genuinely open land between independently mapped carriageways available without allowing posts through the pavement', async () => {
  const { clearingBeside } = await import('../src/world/clear-of-pavement');
  const s = 121844, east = route.sample(s), west = westboundAt(route, s)!;
  expect(west.gapM).toBeGreaterThan(40);
  const c = crossSection(east.width);
  const clearing = clearingBeside(route, (x, z) => route.project(x, z, s, 20));
  const at = (offset: number) => ({ x: east.x + Math.cos(east.heading) * offset, z: east.z - Math.sin(east.heading) * offset });
  const median = at((c.pavedLeftM + west.pavedInnerM) / 2);
  expect(clearing(median.x, median.z, 0, .8)).toEqual(median);
  expect(clearing(east.x, east.z, 0, .8)).toBeNull();
  expect(clearing(west.x, west.z, 0, .8)).toBeNull();
});

it('does not allow a post through a lower westbound roadway merely because the eastbound road is above it', async () => {
  const { clearingBeside } = await import('../src/world/clear-of-pavement');
  const { highwaySide } = await import('../src/world/road-links');
  let checked = 0;
  for (let s = 120000; s <= 124000; s += 50) {
    const west = westboundAt(route, s);
    if (!west || west.gapM < 40 || west.structure === 'tunnel') continue;
    const edge = highwaySide(route, s, -1), y = edge.height + .02 * (west.centreM - edge.paved);
    if (highwaySide(route, s, 1).height - y < 3) continue;
    const clearing = clearingBeside(route, () => ({ chainage: s, lateral: west.centreM }));
    expect(clearing(west.x, west.z, 0, .8, { foot: y - 2, top: y + .5 }), 'site ' + s).toBeNull();
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});

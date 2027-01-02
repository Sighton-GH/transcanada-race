import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { routeFollowingControl, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { Autopilot, AUTOPILOT_PACE, autopilotLanes, FLAT_OUT } from '../src/ai/autopilot';
import { PitPlanner } from '../src/ai/autopilot-pit';
import { FuelStop } from '../src/app/fuel-stop';
import { stationAt, type FuelStation } from '../src/world/fuel-stations';
import { crossSection } from '../src/world/carriageway';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';
import { WorldRoute, type RouteCoordinate, type RoutePackage, type WorldManifest } from '../src/world/route';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { createVehicleState, getVehicleDefinition, requestService, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';
import type { VehicleState } from '../src/vehicles';

// G08 Controls (watch mode), G06 Physics, G09 Opponents. Synthetic routes are test geometry only;
// the packaged drive uses the shipped development excerpt (not full Canada).
function straightRoute(options: { undivided?: boolean; width?: number; bendAtM?: number; bendRadPer10M?: number } = {}): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, z = 0, heading = 0;
  for (let s = 0; s <= 4000; s += 10) {
    if (s > 0) { if (options.bendAtM !== undefined && s > options.bendAtM && s <= options.bendAtM + 200) heading += options.bendRadPer10M ?? .012; x += Math.sin(heading) * 10; z += Math.cos(heading) * 10; }
    const geo = frame.toGlobal({ x, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: options.width ?? 11, sourceId: 'synthetic-autopilot-fixture' });
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-autopilot', title: 'Synthetic autopilot fixture', fullRouteComplete: false, elevationStatus: 'flat test fixture',
    sourceIds: ['synthetic-autopilot-fixture'], origin, points, ...(options.undivided ? { undivided: true } : {}) });
}
function carAt(route: WorldRoute, chainageM: number, lateralM: number, speedMps: number, id = 'northstar-rs'): VehicleState {
  const sample = route.sample(chainageM), def = getVehicleDefinition(id);
  const state = createVehicleState(def, { x: sample.x + Math.cos(sample.heading) * lateralM, y: sample.y + def.cogHeightM, z: sample.z - Math.sin(sample.heading) * lateralM });
  state.heading = sample.heading; state.speedMps = speedMps;
  // As the game while watching: the keyboard's steering help off (TransCanadaGame.syncAssists).
  state.assists.steering = false;
  return state;
}
function other(id: string, progressM: number, laneOffsetM: number, speedMps: number, direction: 1 | -1 = 1): RouteFollowerObstacle {
  return { id, progressM, laneOffsetM, direction, speedMps, lengthM: 4.6, widthM: 2 };
}
/** Run the lane logic for `seconds` without physics: the car holds its pose and speed. */
function hold(pilot: Autopilot, state: VehicleState, route: WorldRoute, progressM: number, obstacles: RouteFollowerObstacle[], seconds: number, divided = false) {
  let last = pilot.step(state, route, { progressM, endM: route.length, elapsedS: 0, obstacles, divided });
  for (let t = VEHICLE_FIXED_DT; t < seconds; t += VEHICLE_FIXED_DT) last = pilot.step(state, route, { progressM, endM: route.length, elapsedS: t, obstacles, divided });
  return last;
}

it('brakes for a slow car in the lane it steers into before it is in line behind that car (a police car at km 439 ran into one)', () => {
  const route = straightRoute(), state = carAt(route, 120, 1.2, 50), plan = { progressM: 120, laneOffsetM: 2.2, targetSpeedMps: 70, endM: route.length, headwayS: 1.25 };
  const input = (gapM: number, speedMps: number, laneOffsetM = 3.6) => routeFollowingControl(state, route, { ...plan, obstacles: [other('slow', 120 + gapM, laneOffsetM, speedMps)] }).input;
  expect(input(90, 19).brake).toBeGreaterThan(.2);
  // Not for one it won't catch, one far ahead, or one in another lane.
  expect(input(90, 49).brake).toBe(0); expect(input(400, 19).brake).toBe(0); expect(input(90, 19, 6).brake).toBe(0);
});
it('a rival on a path slows for a slow car as soon as that car says it is moving into the path, not once it is there', () => {
  const route = straightRoute(), state = carAt(route, 120, 1.8, 70), plan = { progressM: 120, laneOffsetM: 1.8, targetSpeedMps: 75, endM: route.length, closingBrakeMps2: 5, path: { offsetAt: () => 1.8, curvatureAt: () => 0 } };
  const brake = (movingToM?: number) => routeFollowingControl(state, route, { ...plan, obstacles: [{ ...other('slow', 260, -1.8, 8), ...(movingToM === undefined ? {} : { movingToM }) }] }).input.brake;
  expect(brake()).toBe(0); expect(brake(-1.8)).toBe(0); expect(brake(1.8)).toBeGreaterThan(.3);
});
describe('route follower pace options keep the rivals unchanged', () => {
  it.each(VEHICLES.map(v => v.id))('gives %s the same control with explicit rival defaults as with none', id => {
    const route = straightRoute({ bendAtM: 300 });
    for (const [chainage, lateral, speed] of [[120, 1.8, 30], [280, 2.4, 45], [360, -.5, 22], [700, 1.8, 60]] as const) {
      const state = carAt(route, chainage, lateral, speed, id), def = getVehicleDefinition(id);
      const plan = { progressM: chainage, laneOffsetM: 1.8, targetSpeedMps: 40, endM: route.length, grip: .8, obstacles: [other('lead', chainage + 60, 1.8, 20)] };
      expect(routeFollowingControl(state, route, { ...plan, cornerGripFraction: .43, cornerLimitG: .55, brakeGripFraction: .36, previewMaxM: 220, topSpeedMps: def.stockTopSpeedMps }))
        .toEqual(routeFollowingControl(state, route, plan));
    }
  });
  it('plans a faster corner, a harder stop and a longer bend preview when asked', () => {
    const route = straightRoute({ bendAtM: 1200 }), state = carAt(route, 700, 1.8, 90);
    const base = { progressM: 700, laneOffsetM: 1.8, targetSpeedMps: 140, topSpeedMps: 140, endM: route.length };
    // 500 m before the bend: beyond the rivals' 220 m preview, inside the autopilot's.
    expect(routeFollowingControl(state, route, base).targetSpeedMps).toBeCloseTo(140, 5);
    const watching = routeFollowingControl(state, route, { ...base, previewMaxM: AUTOPILOT_PACE.previewMaxM });
    expect(watching.targetSpeedMps).toBeLessThan(90);
    const near = carAt(route, 1150, 1.8, 30);
    const rival = routeFollowingControl(near, route, { ...base, progressM: 1150 });
    const fast = routeFollowingControl(near, route, { ...base, progressM: 1150, cornerGripFraction: AUTOPILOT_PACE.cornerGripFraction, cornerLimitG: AUTOPILOT_PACE.cornerLimitG, brakeGripFraction: AUTOPILOT_PACE.brakeGripFraction });
    expect(fast.targetSpeedMps).toBeGreaterThan(rival.targetSpeedMps * 1.2);
  });
});

describe('autopilot flat out: no lanes, the whole road', () => {
  it('takes a bend on a racing line from the outside across the inside, inside the road edges', () => {
    // A right-hand bend (heading increasing) from 1400 to 1600 m: its outside is on the left (negative offsets).
    const route = straightRoute({ width: 11, bendAtM: 1400, bendRadPer10M: .015 }), def = getVehicleDefinition('northstar-rs');
    const line = new Autopilot().racingLine(route, def), edge = 11 / 2 - def.widthM / 2 - FLAT_OUT.edgeMarginM;
    expect(line.offsetAt(1280)).toBeLessThan(-2);
    expect(line.offsetAt(1500)).toBeGreaterThan(2);
    expect(line.offsetAt(1720)).toBeLessThan(-2);
    let peak = 0;
    for (let s = 1000; s <= 2000; s += 10) { expect(Math.abs(line.offsetAt(s))).toBeLessThanOrEqual(edge + 1e-6); peak = Math.max(peak, Math.abs(line.curvatureAt(s))); }
    // The road turns .0015 rad per metre; the line much less.
    expect(peak).toBeLessThan(.0015 * .8);
  });
  it('goes past a slow car in its path without slowing for it, on either side', () => {
    const route = straightRoute({ width: 11 }), pilot = new Autopilot(), state = carAt(route, 500, 0, 60);
    const step = hold(pilot, state, route, 500, [other('slow', 600, 0, 20)], 1, true);
    expect(step.passing).toBe(true);
    expect(step.targetSpeedMps).toBeGreaterThan(60);
  });
  it('dodges an oncoming car on a two-way road and brakes only when no gap is left', () => {
    const route = straightRoute({ width: 7.4, undivided: true });
    const clear = hold(new Autopilot(), carAt(route, 500, 0, 40), route, 500, [other('oncoming', 700, 0, 25, -1)], 1);
    expect(clear.passing).toBe(true); expect(clear.targetSpeedMps).toBeGreaterThan(35);
    // Cars across the whole road ahead: nowhere to go, so it brakes for them.
    const wall = [-2.4, 0, 2.4].map((offset, i) => other(`wall-${i}`, 560, offset, 10));
    const blocked = hold(new Autopilot(), carAt(route, 500, 0, 40), route, 500, wall, 1);
    expect(blocked.targetSpeedMps).toBeLessThan(39); expect(blocked.input.throttle).toBe(0);
  });
});

describe('autopilot pedals, nitro, recovery and support', () => {
  it('uses nitro on a straight below its top speed and not when the engine is hot or in a bend', () => {
    const route = straightRoute(), top = getVehicleDefinition('northstar-rs').gearRatios.length;
    // A cruising car in top gear: first gear at 40 m/s would hold the throttle back for traction.
    const cool = carAt(route, 400, 2.2, 40); cool.nitro = 100; cool.temperatureC = 90; cool.gear = top;
    expect(new Autopilot().step(cool, route, { progressM: 400, endM: route.length, elapsedS: 0, obstacles: [], divided: false }).input).toMatchObject({ throttle: expect.any(Number), nitro: true, brake: 0, reverse: false, performanceMode: true });
    const hot = carAt(route, 400, 2.2, 40); hot.nitro = 100; hot.temperatureC = AUTOPILOT_PACE.nitroMaxTemperatureC + 5; hot.gear = top;
    expect(new Autopilot().step(hot, route, { progressM: 400, endM: route.length, elapsedS: 0, obstacles: [], divided: false }).input.nitro).toBe(false);
    // 60 m/s, 50 m before a 100 m radius bend (about 31 m/s at 1 g): it brakes instead.
    const bend = straightRoute({ bendAtM: 550, bendRadPer10M: .1 }), late = carAt(bend, 500, 2.2, 60); late.nitro = 100; late.temperatureC = 90; late.gear = top;
    const braking = new Autopilot().step(late, bend, { progressM: 500, endM: bend.length, elapsedS: 0, obstacles: [], divided: false });
    expect(braking.targetSpeedMps).toBeLessThan(60); expect(braking.input.nitro).toBe(false);
  });
  it('backs out and turns round before it asks to be put back on the road', () => {
    const route = straightRoute();
    // Held fast (the pose never changes, as against a wall it cannot leave): it backs out within about a second, then
    // asks for the reset once its manoeuvres run out, never later than recoverAfterS.
    const pilot = new Autopilot(), state = carAt(route, 400, 2.2, 0);
    let reversedAt = -1, recoveredAt = -1;
    for (let tick = 0; tick < 120 * 12 && recoveredAt < 0; tick++) {
      const step = pilot.step(state, route, { progressM: 400, endM: route.length, elapsedS: tick * VEHICLE_FIXED_DT, obstacles: [], divided: false });
      if (step.input.reverse && reversedAt < 0) reversedAt = tick * VEHICLE_FIXED_DT;
      if (step.recover) recoveredAt = tick * VEHICLE_FIXED_DT;
    }
    expect(reversedAt).toBeGreaterThan(.9); expect(reversedAt).toBeLessThan(1.6);
    expect(recoveredAt).toBeGreaterThan(3); expect(recoveredAt).toBeLessThanOrEqual(AUTOPILOT_PACE.recoverAfterS + .02);
    // Stopped facing the wrong way: a full-lock turn towards the road's direction first.
    const turned = carAt(route, 400, 0, 0); turned.heading += Math.PI * .9;
    const turn = new Autopilot().step(turned, route, { progressM: 400, endM: route.length, elapsedS: 0, obstacles: [], divided: false });
    expect(Math.abs(turn.input.steer)).toBe(1); expect(turn.input.reverse).toBe(false); expect(turn.input.throttle).toBeGreaterThan(0);
    // Waiting behind stopped cars across the whole road is not being stuck.
    const wait = new Autopilot(), behind = carAt(route, 400, 0, 0), wall = [-3.6, 0, 3.6].map((offset, i) => other(`stopped-${i}`, 410, offset, 0));
    let recover = false, reverse = false;
    for (let tick = 0; tick < 120 * 12; tick++) { const step = wait.step(behind, route, { progressM: 400, endM: route.length, elapsedS: tick * VEHICLE_FIXED_DT, obstacles: wall, divided: false }); recover ||= step.recover; reverse ||= !!step.input.reverse; }
    expect(recover).toBe(false); expect(reverse).toBe(false);
  });
  it('plans fuel and charging stops from the use it measures, and calls mobile support only when nearly dry', () => {
    const stations: FuelStation[] = [10_000, 40_000].map((chainageM, i) => ({ id: `s${i}`, chainageM, exit: '', place: `Stop ${i}`, services: ['fuel', 'electric'], status: 'modelled', evidence: 'test' }));
    for (const id of ['atlas-v16', 'aurora-e']) {
      const def = getVehicleDefinition(id), electric = def.propulsion === 'electric', state = createVehicleState(def, { x: 0, y: 0, z: 0 });
      const planner = new PitPlanner(), perM = electric ? .0009 : .0004;
      // Measure 5 km of driving at a steady use per metre.
      for (let m = 0; m <= 5000; m += 50) { planner.observe(state, 2000 + m); if (electric) state.energyUsedKwh += perM * 50; else state.fuelUsedL += perM * 50; }
      expect(planner.usePerM(state)).toBeCloseTo(perM, 6);
      // Full: the station 3 km ahead is passed by (it decides once, then plans the next one).
      expect(planner.plan(state, stations, 7000, 60_000, 400)).toBeNull();
      expect(planner.plan(state, stations, 7100, 60_000, 400)).toBeNull();
      // Too little to reach the station after it with the reserve: it pulls in at the next one.
      planner.reset();
      const cap = electric ? def.batteryCapacityKwh : def.fuelCapacityL, short = (perM * 1.15 * 33_000 + .1 * cap) * .95;
      if (electric) state.batteryKwh = short; else state.fuelL = short;
      expect(planner.plan(state, stations, 7000, 60_000, 400)?.id).toBe('s0');
      expect(planner.phase).toBe('approach');
      // Not too far ahead to decide, and never a station it can no longer stop for.
      planner.reset();
      expect(planner.plan(state, stations, 6000, 60_000, 400)).toBeNull();
      expect(planner.plan(state, stations, 9700, 60_000, 400)).toBeNull();
      // Mobile support only when nearly dry and no station is in reach.
      planner.reset();
      if (electric) state.batteryKwh = cap * .04; else state.fuelL = cap * .04;
      expect(planner.wantsSupport(state, stations, 9000, 60_000)).toBe(false);
      expect(planner.wantsSupport(state, stations, 41_000, 60_000)).toBe(true);
      expect(requestService(state, 'mobile')).toBe(true);
      expect(planner.wantsSupport(state, stations, 41_000, 60_000)).toBe(false);
    }
  });
});

describe('autopilot drives the packaged development road (actual Rapier; not full Canada)', () => {
  const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
  const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
  const surface = buildRoadSurface(route);
  const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
  const land = buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface;
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  async function drive(id: string, driver: 'autopilot' | 'rival', grip = 1) {
    const def = getVehicleDefinition(id), start = route.sample(8), offset = Math.min(2.2, start.width * .23);
    const state = createVehicleState(def, { x: start.x + Math.cos(start.heading) * offset, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z - Math.sin(start.heading) * offset });
    state.heading = start.heading; if (driver === 'autopilot') state.assists.steering = false;
    const world = await PhysicsWorld.create(surface, land, state); worlds.push(world);
    const pilot = new Autopilot();
    let progressM = 8, ticks = 0, minEdgeM = Infinity, recovers = 0, nitroTicks = 0, issue: string | null = null;
    while (ticks < 120 * 600 && progressM < route.length - 4) {
      let input;
      if (driver === 'rival') input = routeFollowingControl(state, route, { progressM, laneOffsetM: offset, targetSpeedMps: def.stockTopSpeedMps, endM: route.length, grip, maxThrottle: .85 }).input;
      else { const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: ticks * VEHICLE_FIXED_DT, grip, obstacles: [], divided: false }); input = step.input; if (step.recover) recovers++; if (input.nitro) nitroTicks++; }
      world.step(input, { grip }); ticks++;
      const local = world.body.translation();
      if (Math.hypot(local.x, local.z) > 2048) world.rebase({ x: Math.round(local.x / 256) * 256, y: 0, z: Math.round(local.z / 256) * 256 });
      const projection = route.project(state.position.x, state.position.z, progressM, 100);
      progressM = projection.chainage;
      minEdgeM = Math.min(minEdgeM, projection.sample.width / 2 - Math.abs(projection.lateral) - def.widthM / 2);
      if (state.destroyed || state.position.y < projection.sample.y - 3 || minEdgeM < -1) { issue = `left the road or was destroyed at ${progressM.toFixed(0)} m`; break; }
    }
    return { timeS: ticks * VEHICLE_FIXED_DT, completed: progressM >= route.length - 4, issue, minEdgeM, recovers, nitroS: nitroTicks * VEHICLE_FIXED_DT, impacts: world.impactCount, damage: state.damage.structure, peakMps: state.peakSpeedMps };
  }
  // The lightest rear-drive car, the heaviest electric, the grippiest electric and the least grip.
  it.each(['northstar-rs', 'aurora-e', 'vesper-e', 'kestrel-918'])('drives %s end to end on the road, much faster than a rival would', async id => {
    const watched = await drive(id, 'autopilot'), rival = await drive(id, 'rival');
    expect(watched.issue, JSON.stringify(watched)).toBeNull(); expect(watched.completed).toBe(true);
    expect(watched.minEdgeM).toBeGreaterThan(-.2); expect(watched.impacts).toBe(0); expect(watched.damage).toBe(0); expect(watched.recovers).toBe(0);
    expect(watched.nitroS).toBeGreaterThan(5); expect(watched.peakMps).toBeGreaterThan(getVehicleDefinition(id).stockTopSpeedMps * .55);
    expect(rival.completed).toBe(true);
    expect(watched.timeS).toBeLessThan(rival.timeS * .85);
  }, 120_000);
  it('slows for a wet road and still stays on it', async () => {
    const dry = await drive('aurora-e', 'autopilot'), wet = await drive('aurora-e', 'autopilot', .65);
    expect(wet.issue, JSON.stringify(wet)).toBeNull(); expect(wet.completed).toBe(true); expect(wet.minEdgeM).toBeGreaterThan(-.2);
    expect(wet.timeS).toBeGreaterThan(dry.timeS);
  }, 120_000);
});

describe('autopilot closing on slower traffic at speed (actual Rapier, synthetic flat road)', () => {
  const flat = { positions: new Float32Array([-3000, 0, -3000, 5000, 0, -3000, -3000, 0, 7000, 5000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  /** Slow cars move at constant speed in the given lanes; the gap is bumper to bumper while sharing a lane. */
  async function closeOn(slowLanes: number[], leadSpeedMps: number) {
    const route = straightRoute({ width: 11 }), lanes = autopilotLanes(route, 0, true), def = getVehicleDefinition('northstar-rs');
    const state = carAt(route, 20, lanes[0]!.offsetM, 0);
    const world = await PhysicsWorld.create(flat, null, state); worlds.push(world);
    const pilot = new Autopilot(), slow = slowLanes.map(index => other(`slow-${index}`, 1400, lanes[index]!.offsetM, leadSpeedMps));
    let progressM = 20, minGapM = Infinity, peakMps = 0, recovers = 0, ticks = 0;
    while (ticks < 120 * 150 && progressM < route.length - 300) {
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: ticks * VEHICLE_FIXED_DT, obstacles: slow, divided: true });
      if (step.recover) recovers++;
      world.step(step.input); ticks++;
      for (const car of slow) car.progressM += leadSpeedMps * VEHICLE_FIXED_DT;
      const projection = route.project(state.position.x, state.position.z, progressM, 100);
      progressM = projection.chainage; peakMps = Math.max(peakMps, state.speedMps);
      for (const car of slow) if (Math.abs(car.laneOffsetM - projection.lateral) < (def.widthM + car.widthM) / 2) minGapM = Math.min(minGapM, car.progressM - progressM - (def.lengthM + car.lengthM) / 2 < -(def.lengthM + car.lengthM) ? Infinity : car.progressM - progressM - (def.lengthM + car.lengthM) / 2);
    }
    return { progressM, minGapM, peakMps, recovers, speedMps: state.speedMps, passed: slow.every(car => progressM > car.progressM + 5), impacts: world.impactCount };
  }
  it('slows to the speed of a wall of slow cars across every lane without closing inside 3 m', async () => {
    const result = await closeOn([0, 1, 2], 20);
    expect(result.peakMps).toBeGreaterThan(60);
    expect(result.minGapM, JSON.stringify(result)).toBeGreaterThan(3);
    expect(result.passed).toBe(false); expect(result.recovers).toBe(0);
    expect(Math.abs(result.speedMps - 20)).toBeLessThan(3);
  }, 60_000);
  it('passes a slow car at speed in a clear lane', async () => {
    const result = await closeOn([0], 20);
    expect(result.passed, JSON.stringify(result)).toBe(true);
    expect(result.minGapM, JSON.stringify(result)).toBeGreaterThan(3); expect(result.recovers).toBe(0);
  }, 60_000);
});

describe('autopilot slows for sharp dips and crests (actual Rapier, Hope road profile on a straight)', () => {
  // Heights every 4 m from km 4.9 to km 5.3 of the shipped Hope road (nrn-bc-hope-offline-v1): a bridge that
  // falls at 6.6% straight into a 7.4% climb. Live race drives at 230 km/h were totalled here (front, about
  // 68 m/s). The profile is copied, the road is a synthetic straight so the test needs no streamed tiles.
  const DIP_M = [
    0, -.106, -.236, -.371, -.538, -.71, -.914, -1.124, -1.359, -1.605, -1.865, -2.141, -2.423, -2.724, -3.029, -3.345, -3.665, -3.989, -4.308,
    -4.625, -4.925, -5.214, -5.483, -5.731, -5.966, -6.178, -6.384, -6.577, -6.771, -6.964, -7.165, -7.369, -7.584, -7.803, -8.033, -8.266, -8.505,
    -8.749, -8.996, -9.25, -9.505, -9.766, -10.028, -10.29, -10.544, -10.794, -11.01, -11.213, -11.36, -11.473, -11.525, -11.514, -11.458, -11.318,
    -11.156, -10.912, -10.657, -10.362, -10.06, -9.748, -9.439, -9.132, -8.841, -8.554, -8.286, -8.023, -7.771, -7.525, -7.284, -7.049, -6.816,
    -6.588, -6.361, -6.138, -5.918, -5.702, -5.49, -5.281, -5.077, -4.874, -4.675, -4.477, -4.283, -4.089, -3.903, -3.718, -3.551, -3.386, -3.249,
    -3.117, -3.014, -2.919, -2.847, -2.781, -2.727, -2.673, -2.62, -2.557, -2.485, -2.397, -2.293];
  const FROM_M = 1200, worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  function profileRoute(sign: 1 | -1): WorldRoute {
    const height = (s: number) => {
      const i = (s - FROM_M) / 4, n = DIP_M.length - 1, at = (k: number) => DIP_M[k]!;
      if (i <= 0) return (at(1) - at(0)) * i;
      if (i >= n) return at(n) + (at(n) - at(n - 1)) * (i - n);
      const k = Math.floor(i); return at(k) + (at(k + 1) - at(k)) * (i - k);
    };
    const origin = { lat: 49.3, lon: -123.1, height: 100 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
    let chainage = 0;
    for (let s = 0; s <= 2400; s += 4) {
      const geo = frame.toGlobal({ x: 0, y: sign * height(s), z: s });
      if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
      points.push({ ...geo, chainage, width: 9.2, sourceId: 'synthetic-hope-dip' });
    }
    return new WorldRoute({ schemaVersion: 1, id: 'synthetic-hope-dip', title: 'Hope km 5.1 dip on a straight', fullRouteComplete: false,
      elevationStatus: 'copied source-derived profile on a synthetic straight', sourceIds: ['synthetic-hope-dip'], origin, points });
  }
  async function through(id: string, sign: 1 | -1) {
    const route = profileRoute(sign), def = getVehicleDefinition(id), start = route.sample(400);
    const state = createVehicleState(def, { x: start.x + Math.cos(start.heading) * 1.58, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z - Math.sin(start.heading) * 1.58 });
    state.heading = start.heading;
    const world = await PhysicsWorld.create(buildRoadSurface(route), null, state); worlds.push(world);
    const pilot = new Autopilot();
    let progressM = 400, airborneS = 0, bottomKmh = 0, peakBeforeKmh = 0;
    for (let tick = 0; tick < 120 * 60 && progressM < FROM_M + 600 && !state.destroyed; tick++) {
      world.step(pilot.step(state, route, { progressM, endM: route.length, elapsedS: tick * VEHICLE_FIXED_DT, obstacles: [], divided: true }).input, {});
      progressM = route.project(state.position.x, state.position.z, progressM, 50).chainage;
      if (progressM > FROM_M && Object.values(state.wheels).every(wheel => !wheel.grounded)) airborneS += VEHICLE_FIXED_DT;
      if (Math.abs(progressM - (FROM_M + 200)) < 2) bottomKmh = state.speedMps * 3.6;
      if (progressM < FROM_M) peakBeforeKmh = Math.max(peakBeforeKmh, state.speedMps * 3.6);
    }
    return { destroyed: state.destroyed, impacts: world.impactCount, damage: state.damage.structure, airborneS, bottomKmh, peakBeforeKmh, progressM };
  }
  it('arrives at the bottom of the dip slowly enough for the suspension, after running much faster before it', async () => {
    // Held at 200 km/h through this dip the heaviest electric car was totalled (180 was fine), the default car at 218.
    const run = await through('aurora-e', 1);
    expect(run.bottomKmh, JSON.stringify(run)).toBeLessThan(180); expect(run.bottomKmh).toBeGreaterThan(130);
    expect(run.peakBeforeKmh).toBeGreaterThan(260);
  }, 60_000);
  it.each(['atlas-v16', 'aurora-e', 'northstar-rs'])('takes %s through the dip and over the same shape as a crest without a hit', async id => {
    for (const sign of [1, -1] as const) {
      const run = await through(id, sign);
      expect(run.destroyed, JSON.stringify({ sign, ...run })).toBe(false); expect(run.impacts).toBe(0); expect(run.damage).toBe(0);
      expect(run.airborneS).toBeLessThan(.15); expect(run.progressM).toBeGreaterThan(FROM_M + 590);
      expect(run.bottomKmh).toBeGreaterThan(120);
    }
  }, 120_000);
});

describe('autopilot takes a long fast bend with a car alongside (actual Rapier, synthetic flat road)', () => {
  // The Hope road's km 9.5 bend: about 670 m radius, entered at near 300 km/h, with a car held alongside on the inside.
  // Lane driving with a 1 g plan once ran over 2 m wide here and spun the heavy cars into the barrier.
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  async function bend(id: string) {
    const route = straightRoute({ width: 9.2, bendAtM: 1400, bendRadPer10M: .015 }), lanes = autopilotLanes(route, 1000, true), left = lanes.at(-1)!.offsetM;
    const def = getVehicleDefinition(id), state = carAt(route, 900, left, 300 / 3.6, id);
    state.position.y += ROAD_SURFACE_RISE_M;
    const world = await PhysicsWorld.create(buildRoadSurface(route), null, state); worlds.push(world);
    const pilot = new Autopilot();
    let progressM = 900, minEdgeM = Infinity, minGapM = Infinity;
    for (let tick = 0; tick < 120 * 20 && progressM < 1800 && !state.destroyed; tick++) {
      const beside = other('beside', progressM - 2, lanes[0]!.offsetM, state.speedMps);
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: tick * VEHICLE_FIXED_DT, obstacles: [beside], divided: true });
      world.step(step.input, {});
      const projection = route.project(state.position.x, state.position.z, progressM, 50);
      progressM = projection.chainage;
      minEdgeM = Math.min(minEdgeM, projection.sample.width / 2 - Math.abs(projection.lateral) - def.widthM / 2);
      minGapM = Math.min(minGapM, Math.abs(projection.lateral - beside.laneOffsetM) - (def.widthM + beside.widthM) / 2);
    }
    return { destroyed: state.destroyed, impacts: world.impactCount, minEdgeM, minGapM, progressM };
  }
  it.each(['aurora-e', 'atlas-v16'])('keeps %s on the road and clear of the car beside it at near 300 km/h', async id => {
    const run = await bend(id);
    expect(run.destroyed, JSON.stringify(run)).toBe(false); expect(run.impacts).toBe(0);
    expect(run.minEdgeM, JSON.stringify(run)).toBeGreaterThan(0); expect(run.minGapM, JSON.stringify(run)).toBeGreaterThan(.2); expect(run.progressM).toBeGreaterThan(1790);
  }, 60_000);
});

describe('autopilot stops for energy as a driver would (actual Rapier, synthetic divided road)', () => {
  // The game loop's energy path: FuelStop starts the stationary fill a second after the car stops beside the pumps.
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  const station: FuelStation = { id: 'test-stop', chainageM: 2300, exit: '', place: 'Test Stop', services: ['fuel', 'electric'], status: 'modelled', evidence: 'test fixture' };
  async function drive(id: string, startFraction: number, blockedSlowLane = false) {
    const route = straightRoute({ width: 9.2 }), lanes = autopilotLanes(route, 400, true);
    // The physics surface reaches over the outside shoulder, where the game's ground and shoulder mesh carry the car.
    const surface = buildRoadSurface(straightRoute({ width: 2 * crossSection(9.2).pavedRightM + 1 }));
    const def = getVehicleDefinition(id), state = carAt(route, 300, lanes[blockedSlowLane ? 1 : 0]!.offsetM, 0, id);
    state.position.y += ROAD_SURFACE_RISE_M;
    if (def.propulsion === 'electric') state.batteryKwh = def.batteryCapacityKwh * startFraction; else state.fuelL = def.fuelCapacityL * startFraction;
    const world = await PhysicsWorld.create(surface, null, state); worlds.push(world);
    const pilot = new Autopilot(), fuelStop = new FuelStop([station]);
    let progressM = 300, stoppedAtM: number | null = null, stoppedLateralM = 0, filledAtS: number | null = null, maxPhase = '', mergedAtM: number | null = null;
    const phases: string[] = [];
    // A 260 kWh pack takes about 95 s at the station's fixed charge rate, against about 31 s to fill a
    // 100 L tank, so the electric car needs more simulated time to stop, fill and get back up to speed.
    const budgetS = def.propulsion === 'electric' ? 220 : 150;
    for (let tick = 0; tick < 120 * budgetS && progressM < 3600 && !state.destroyed; tick++) {
      const elapsedS = tick * VEHICLE_FIXED_DT;
      // A car that keeps alongside in the slow lane, so it can never move over.
      const obstacles = blockedSlowLane ? [other('alongside', progressM - 1, lanes[0]!.offsetM, state.speedMps)] : [];
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS, obstacles, divided: true, stations: [station] });
      if (step.serviceRequest) requestService(state, step.serviceRequest);
      if (step.pit && phases.at(-1) !== step.pit) phases.push(step.pit);
      const projection = route.project(state.position.x, state.position.z, progressM, 50), sample = projection.sample;
      const active = ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase);
      const atStation = !!stationAt([station], projection.chainage, sample, projection.lateral, def.propulsion === 'electric' ? 'electric' : 'fuel') && Math.abs(state.speedMps) < .5;
      world.step(step.input, active ? { service: { partnerPresent: state.service.mode === 'mobile' || atStation, resource: state.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation } } : {});
      fuelStop.update(state, { chainage: projection.chainage, lateral: projection.lateral, sample }, VEHICLE_FIXED_DT);
      progressM = route.project(state.position.x, state.position.z, progressM, 50).chainage;
      if (step.pit === 'stopped' && stoppedAtM === null) { stoppedAtM = progressM; stoppedLateralM = projection.lateral; }
      if (state.service.phase === 'complete' && filledAtS === null) filledAtS = elapsedS;
      if (stoppedAtM !== null && step.pit === null && mergedAtM === null) mergedAtM = progressM;
      maxPhase = state.service.phase === 'transferring' ? 'transferring' : maxPhase;
    }
    const left = def.propulsion === 'electric' ? state.batteryKwh / def.batteryCapacityKwh : state.fuelL / def.fuelCapacityL;
    return { destroyed: state.destroyed, impacts: world.impactCount, phases, stoppedAtM, stoppedLateralM, filledAtS, maxPhase, mergedAtM, progressM, left, finalLateralM: route.project(state.position.x, state.position.z, progressM, 50).lateral, slowLaneM: lanes[0]!.offsetM };
  }
  it.each(['aurora-e', 'atlas-v16'])('pulls %s in beside the pumps when low, fills up and merges back', async id => {
    const run = await drive(id, .12);
    expect(run.destroyed, JSON.stringify(run)).toBe(false); expect(run.impacts).toBe(0);
    expect(run.phases, JSON.stringify(run)).toEqual(['approach', 'stopped', 'leaving']);
    expect(Math.abs(run.stoppedAtM! - station.chainageM)).toBeLessThan(25);
    expect(run.stoppedLateralM).toBeGreaterThan(crossSection(9.2).rightEdgeM);
    expect(run.maxPhase).toBe('transferring'); expect(run.filledAtS).not.toBeNull(); expect(run.left).toBeGreaterThan(.95);
    // Back on the road and flat out again after the stop.
    expect(run.mergedAtM).not.toBeNull(); expect(Math.abs(run.finalLateralM)).toBeLessThan(9.2 / 2 - 1); expect(run.progressM).toBeGreaterThan(3590);
  }, 90_000);
  it('drives on, never stopping in a lane, when traffic keeps it out of the slow lane', async () => {
    const run = await drive('atlas-v16', .12, true);
    expect(run.phases, JSON.stringify(run)).toEqual(['approach']); expect(run.stoppedAtM).toBeNull();
    expect(run.impacts).toBe(0); expect(run.progressM).toBeGreaterThan(3590);
  }, 60_000);
  it('drives past the pumps with enough on board', async () => {
    const run = await drive('atlas-v16', .9);
    expect(run.phases).toEqual([]); expect(run.stoppedAtM).toBeNull(); expect(run.progressM).toBeGreaterThan(3590);
  }, 60_000);
});


describe('autopilot after the player hands back control or knocks it about (actual Rapier, road on open ground)', () => {
  // A 9.2 m road strip on a flat field, so the car can be left off the road. G08: pressing O hands the car back, and the
  // game resets the autopilot (clearTransientInput), as here.
  const field = { positions: new Float32Array([-3000, 0, -3000, 3000, 0, -3000, -3000, 0, 7000, 3000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  type Setup = (state: VehicleState) => void;
  async function handBack(setup: Setup, id = 'northstar-rs', wall?: { aheadM: number; forS: number }) {
    const route = straightRoute({ width: 9.2 }), def = getVehicleDefinition(id), state = carAt(route, 600, 0, 0, id);
    state.position.y += ROAD_SURFACE_RISE_M; setup(state);
    const world = await PhysicsWorld.create(buildRoadSurface(route), field, state); worlds.push(world);
    const start = route.project(state.position.x, state.position.z, 600, 100);
    let obstacle = wall ? world.addBoxObstacle({ x: state.position.x + Math.sin(state.heading) * wall.aheadM, y: state.position.y, z: state.position.z + Math.cos(state.heading) * wall.aheadM }, { x: 3, y: 1.5, z: .3 }) : null;
    const pilot = new Autopilot(); pilot.reset();
    let progressM = start.chainage, racingAtS: number | null = null, recovers = 0, ticks = 0, onRoadS = 0, impactsAfterStart = 0;
    const impactsAtStart = world.impactCount;
    for (; ticks < 120 * 45 && racingAtS === null && !state.destroyed; ticks++) {
      const t = ticks * VEHICLE_FIXED_DT;
      if (obstacle && wall && t >= wall.forS) { world.removeObstacle(obstacle); obstacle = null; }
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: t, obstacles: [], divided: true });
      if (step.recover) recovers++;
      world.step(step.input, {});
      const p = route.project(state.position.x, state.position.z, progressM, 120);
      progressM = p.chainage;
      const onRoad = Math.abs(p.lateral) < 9.2 / 2 - def.widthM / 2, facing = Math.abs(Math.atan2(Math.sin(p.sample.heading - state.heading), Math.cos(p.sample.heading - state.heading))) < .2;
      onRoadS = onRoad && facing ? onRoadS + VEHICLE_FIXED_DT : 0;
      if (onRoadS > 1 && state.speedMps > 40) racingAtS = t;
    }
    impactsAfterStart = world.impactCount - impactsAtStart;
    return { racingAtS, recovers, impacts: impactsAfterStart, destroyed: state.destroyed, manoeuvres: pilot.manoeuvreCount, speedKmh: Math.round(state.speedMps * 3.6) };
  }
  const turn = (state: VehicleState, rad: number) => { state.heading += rad; state.rotation = { x: 0, y: Math.sin(state.heading / 2), z: 0, w: Math.cos(state.heading / 2) }; };
  const shift = (state: VehicleState, lateralM: number) => { state.position.x += Math.cos(state.heading) * lateralM; state.position.z -= Math.sin(state.heading) * lateralM; };
  it.each([
    ['stopped on the road facing the wrong way', (s: VehicleState) => turn(s, Math.PI)],
    ['stopped 20 m off the road, facing away from it', (s: VehicleState) => { shift(s, 20); turn(s, 1.1); }],
    ['stopped across the road', (s: VehicleState) => turn(s, Math.PI / 2)],
    ['at 250 km/h, 3 m off its line and heading for the edge', (s: VehicleState) => { shift(s, 3); turn(s, .05); s.speedMps = 250 / 3.6; }],
    ['spun by a knock at 160 km/h', (s: VehicleState) => { s.speedMps = 45; turn(s, .9); s.yawRate = 1.2; s.lateralSpeedMps = 6; }],
  ])('races again by itself, with no reset, when handed back %s', async (_name, setup) => {
    const run = await handBack(setup as Setup);
    expect(run.racingAtS, JSON.stringify(run)).not.toBeNull(); expect(run.racingAtS!).toBeLessThan(25);
    expect(run.recovers).toBe(0); expect(run.destroyed).toBe(false); expect(run.impacts).toBe(0);
  }, 60_000);
  it('backs away from a car parked across its nose, then races on once it moves', async () => {
    // The player parks in front of it (a box 3 m ahead for 4 s): it pushes, backs off, and goes once the way is clear.
    const run = await handBack(() => undefined, 'atlas-v16', { aheadM: 3.4, forS: 4 });
    expect(run.racingAtS, JSON.stringify(run)).not.toBeNull(); expect(run.racingAtS!).toBeLessThan(25);
    expect(run.recovers).toBe(0); expect(run.destroyed).toBe(false); expect(run.manoeuvres).toBeGreaterThan(0);
  }, 60_000);
});

describe('autopilot flat out through traffic with real car bodies (actual Rapier, synthetic roads)', () => {
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  /** Traffic drives as rivals do (route follower, own lane); the autopilot sees them as the game's obstacle list. */
  async function throughTraffic(undivided: boolean, id: string) {
    const width = undivided ? 7.4 : 11, route = straightRoute({ width, undivided, bendAtM: 1800, bendRadPer10M: .01 });
    const lanes = undivided ? [width / 4, -width / 4] : autopilotLanes(route, 0, true).map(l => l.offsetM);
    const state = carAt(route, 60, 0, 30, id);
    state.position.y += ROAD_SURFACE_RISE_M;
    const world = await PhysicsWorld.create(buildRoadSurface(route), null, state); worlds.push(world);
    const traffic: Array<{ id: string; lane: number; direction: 1 | -1; speed: number; progressM: number }> = [];
    for (let k = 0; k < 9; k++) {
      const oncoming = undivided && k % 3 === 2, lane = oncoming ? lanes[1]! : lanes[k % (undivided ? 1 : lanes.length)]!;
      const progressM = oncoming ? 1500 + k * 250 : 400 + k * 260, speed = 16 + (k % 4) * 3;
      const car = carAt(route, progressM, lane, speed, k % 2 ? 'aurora-e' : 'atlas-v16');
      car.position.y += ROAD_SURFACE_RISE_M;
      if (oncoming) turn180(car);
      world.addAgent(`car-${k}`, car); traffic.push({ id: `car-${k}`, lane, direction: oncoming ? -1 : 1, speed, progressM });
    }
    const pilot = new Autopilot();
    let progressM = 60, ticks = 0, passed = 0;
    const ahead = new Set<string>();
    while (ticks < 120 * 120 && progressM < 3800 && !state.destroyed) {
      const obstacles: RouteFollowerObstacle[] = traffic.map(car => {
        const agent = world.getAgent(car.id)!.state, p = route.project(agent.position.x, agent.position.z, car.progressM, 60);
        car.progressM = p.chainage;
        world.setAgentInput(car.id, routeFollowingControl(agent, route, { progressM: p.chainage, laneOffsetM: car.direction > 0 ? car.lane : -car.lane, direction: car.direction, targetSpeedMps: car.speed, endM: route.length }).input);
        return { id: car.id, progressM: p.chainage, laneOffsetM: p.lateral, direction: car.direction, speedMps: Math.max(0, agent.speedMps), lengthM: getVehicleDefinition(agent.definitionId).lengthM, widthM: getVehicleDefinition(agent.definitionId).widthM };
      });
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: ticks * VEHICLE_FIXED_DT, obstacles, divided: !undivided });
      world.step(step.input, {}); ticks++;
      progressM = route.project(state.position.x, state.position.z, progressM, 60).chainage;
      for (const car of traffic) if (car.direction > 0 && car.progressM < progressM - 10) ahead.add(car.id);
    }
    passed = ahead.size;
    return { impacts: world.impactCount, destroyed: state.destroyed, progressM, timeS: ticks * VEHICLE_FIXED_DT, passed, sameWay: traffic.filter(car => car.direction > 0 && (ahead.has(car.id) || car.progressM < 3780)).length };
  }
  function turn180(state: VehicleState) { state.heading += Math.PI; state.rotation = { x: 0, y: Math.sin(state.heading / 2), z: 0, w: Math.cos(state.heading / 2) }; }
  it.each([[false, 'northstar-rs'], [false, 'atlas-v16'], [true, 'northstar-rs'], [true, 'aurora-e']] as const)('undivided=%s: %s passes the traffic without touching anyone', async (undivided, id) => {
    const run = await throughTraffic(undivided, id);
    expect(run.impacts, JSON.stringify(run)).toBe(0); expect(run.destroyed).toBe(false);
    expect(run.progressM).toBeGreaterThan(3790); expect(run.passed, JSON.stringify(run)).toBe(run.sameWay);
  }, 120_000);
});

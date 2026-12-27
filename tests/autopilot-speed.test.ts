import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { Autopilot, FLAT_OUT, autopilotLanes } from '../src/ai/autopilot';
import type { RouteFollowerObstacle } from '../src/ai/physical-agents';
import { AUTOPILOT_KMH, autopilotSpeed, defaultSettings, stepAutopilotSpeed, validateSettings } from '../src/app/settings';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../src/vehicles';

describe('the speed the player sets for the autopilot', () => {
  it('keeps to sensible speeds, and 0 is as fast as it can', () => {
    expect(defaultSettings().autopilotKmh).toBe(0);
    expect(validateSettings({ version: 1 }).autopilotKmh).toBe(0); // settings saved before it existed
    expect(validateSettings({ version: 1, autopilotKmh: 100 }).autopilotKmh).toBe(100);
    for (const bad of [Number.NaN, -20, '90', null]) expect(validateSettings({ version: 1, autopilotKmh: bad }).autopilotKmh).toBe(0);
    expect(autopilotSpeed(5)).toBe(AUTOPILOT_KMH.min); expect(autopilotSpeed(9000)).toBe(AUTOPILOT_KMH.max);
  });
  it('steps by ten, starting from the speed it drives now', () => {
    expect(stepAutopilotSpeed(0, false, 287, 400)).toBe(280);
    expect(stepAutopilotSpeed(0, false, 280, 400)).toBe(270);
    expect(stepAutopilotSpeed(0, true, 287, 400)).toBe(0);
    expect(stepAutopilotSpeed(100, true, 0, 400)).toBe(110); expect(stepAutopilotSpeed(100, false, 0, 400)).toBe(90);
    expect(stepAutopilotSpeed(95, true, 0, 400)).toBe(100); expect(stepAutopilotSpeed(95, false, 0, 400)).toBe(90);
    expect(stepAutopilotSpeed(30, false, 0, 400)).toBe(30); expect(stepAutopilotSpeed(0, false, 0, 400)).toBe(30);
    expect(stepAutopilotSpeed(390, true, 0, 400)).toBe(0);
  });
});

describe('the autopilot held to a speed (actual Rapier, straight road)', () => {
  const flat = { positions: new Float32Array([-3000, 0, -3000, 5000, 0, -3000, -3000, 0, 9000, 5000, 0, 9000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  // Test geometry only: 8 km straight and level.
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  for (let z = 0, chainage = 0; z <= 8000; z += 10) {
    const geo = frame.toGlobal({ x: 0, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 11, sourceId: 'synthetic-autopilot-fixture' });
  }
  const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-autopilot-speed', title: 'Synthetic autopilot fixture', fullRouteComplete: false, elevationStatus: 'flat test fixture', sourceIds: ['synthetic-autopilot-fixture'], origin, points });
  async function run(kmhAt: (s: number) => number, seconds: number, startMps: number, slow: RouteFollowerObstacle[] = []) {
    const def = getVehicleDefinition('northstar-rs'), lanes = autopilotLanes(route, 0, true);
    const state = createVehicleState(def, { x: lanes[0]!.offsetM, y: ROAD_SURFACE_RISE_M + def.cogHeightM, z: 20 }); state.speedMps = startMps;
    const world = await PhysicsWorld.create(flat, null, state); worlds.push(world);
    const pilot = new Autopilot(); let progressM = 20; const speeds: number[] = [], offsets: number[] = [];
    for (let tick = 0; tick < seconds * 120; tick++) {
      const kmh = kmhAt(tick / 120), step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: tick * VEHICLE_FIXED_DT, obstacles: slow, divided: true, ...(kmh ? { maxMps: kmh / 3.6 } : {}) });
      expect(step.recover).toBe(false); world.step(step.input);
      for (const car of slow) car.progressM += car.speedMps * VEHICLE_FIXED_DT;
      const at = route.project(state.position.x, state.position.z, progressM, 100); progressM = at.chainage;
      speeds.push(state.speedMps * 3.6); offsets.push(at.lateral);
    }
    return { speeds, offsets, progressM, impacts: world.impactCount };
  }
  const last = (values: number[], seconds: number) => values.slice(-seconds * 120);
  it.each([50, 100, 130, 200])('holds %i km/h', async kmh => {
    const { speeds, impacts } = await run(() => kmh, 25, 10), end = last(speeds, 5);
    expect(impacts).toBe(0); expect(Math.max(...speeds)).toBeLessThan(kmh + 4);
    expect(Math.min(...end)).toBeGreaterThan(kmh - 6);
  }, 60_000);
  it('slows from fast to the new speed, and speeds up again when it may', async () => {
    const { speeds, impacts } = await run(s => s < 12 ? 0 : s < 24 ? 90 : 0, 32, 30);
    expect(impacts).toBe(0);
    expect(speeds[12 * 120 - 1]!).toBeGreaterThan(180);
    expect(Math.abs(speeds[24 * 120 - 1]! - 90)).toBeLessThan(6);
    expect(speeds.at(-1)!).toBeGreaterThan(160);
  }, 60_000);
  it('keeps to its lane at a calm speed, and overtakes a slower car', async () => {
    expect(100 / 3.6).toBeLessThan(FLAT_OUT.calmMps);
    const lanes = autopilotLanes(route, 0, true);
    const alone = await run(() => 100, 25, 25);
    expect(Math.max(...last(alone.offsets, 15).map(m => Math.abs(m - lanes[0]!.offsetM)))).toBeLessThan(.5);
    const slow: RouteFollowerObstacle = { id: 'slow', progressM: 250, laneOffsetM: lanes[0]!.offsetM, direction: 1, speedMps: 18, lengthM: 4.6, widthM: 1.9 };
    const passed = await run(() => 100, 50, 25, [slow]);
    expect(passed.impacts).toBe(0); expect(passed.progressM).toBeGreaterThan(slow.progressM + 20);
    expect(Math.abs(passed.offsets.at(-1)! - lanes[0]!.offsetM)).toBeLessThan(.6);
  }, 60_000);
});

import { describe, expect, it } from 'vitest';
import { plannedStop } from '../src/ai/rivals';
import { PhysicalAgentCoordinator, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { FuelStop } from '../src/app/fuel-stop';
import { DriveDirection } from '../src/app/drive-direction';
import { PhysicsWorld } from '../src/app/physics-world';
import { raceMetadata } from '../src/app/race-route';
import { createCampaign, stepCampaign, type RouteMetadata } from '../src/race';
import { cancelService, createVehicleState, getVehicleDefinition, requestService, stepSupportTruck, stepVehicle, VEHICLES, VEHICLE_FIXED_DT as dt, type VehicleInput, type VehicleState } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

// Regressions found by the bug hunt of 22 December. Synthetic roads and slopes are test geometry only.
const ROLL: VehicleInput = { throttle: 0, brake: 0, steer: 0 };
async function onSlope(slopeX: number, edit?: (s: VehicleState) => void) {
  const s = createVehicleState('northstar-rs', { x: 0, y: .62, z: 0 }), roll = Math.atan(slopeX); edit?.(s);
  s.rotation = { x: 0, y: 0, z: Math.sin(roll / 2), w: Math.cos(roll / 2) };
  const positions = new Float32Array([[-300, -300], [300, -300], [-300, 300], [300, 300]].flatMap(([x, z]) => [x!, x! * slopeX, z!]));
  return PhysicsWorld.create({ positions, indices: new Uint32Array([0, 2, 1, 1, 2, 3]) } as never, null, s);
}
const station = { id: 'x', chainageM: 100, exit: '1', place: 'X', services: ['fuel' as const], status: 'modelled' as const, evidence: '' };
const atPumps = { chainage: 100, lateral: 5, sample: { width: 9.2 } };
const pumping = (s: VehicleState, at = true) => ({ service: { partnerPresent: at, resource: s.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation: at } });

describe('a stopped car', () => {
  it.each([['pedals released', ROLL, true], ['handbrake', { ...ROLL, handbrake: true }, true], ['brake without ABS', { ...ROLL, brake: 1 }, false]] as const)('does not slide down a 6%% side slope: %s', async (_name, input, abs) => {
    const w = await onSlope(-.06, s => { s.assists.abs = abs; });
    for (let i = 0; i < 240; i++) w.step({ ...ROLL, brake: 1 });
    const x = w.state.position.x; for (let i = 0; i < 1200; i++) w.step(input);
    expect(Math.abs(w.state.position.x - x)).toBeLessThan(.5); w.dispose();
  });
});

describe('refuelling', () => {
  it('starts a fill again after the car rolled, but not one the driver cancelled', () => {
    const s = createVehicleState('atlas-v16'), stop = new FuelStop([station]); s.fuelL = 20;
    const run = (seconds: number) => { for (let t = 0; t < seconds; t += dt) { stepVehicle(s, { ...ROLL, brake: 1 }, pumping(s, !!stop.station(s, atPumps))); stop.update(s, atPumps, dt); } };
    run(4); expect(s.service.phase).toBe('transferring');
    s.speedMps = .8; stepVehicle(s, ROLL, pumping(s, false)); expect(s.service.phase).toBe('cancelled');
    run(9); expect(s.service.phase).toBe('transferring');
    cancelService(s); run(9); expect(s.service.phase).toBe('cancelled');
  });
  it('holds the car at the pumps until the throttle, and lets the brake key select reverse once it is full', () => {
    const s = createVehicleState('atlas-v16'), stop = new FuelStop([station]), none = { throttle: 0, brake: 0 }, brake = { throttle: 0, brake: 1 };
    s.fuelL = 20; expect(stop.holds(s, true, none)).toBe(true); expect(stop.holds(s, true, brake)).toBe(true);
    expect(stop.holds(s, true, { throttle: 1, brake: 0 })).toBe(false); expect(stop.holds(s, false, none)).toBe(false);
    s.fuelL = 100; for (let t = 0; t < 2; t += dt) stop.update(s, atPumps, dt);
    expect(stop.holds(s, true, none)).toBe(true); expect(stop.holds(s, true, brake)).toBe(false);
    expect(new DriveDirection().hold()).toEqual({ throttle: 0, brake: 1, reverse: false });
  });
  it('fills a hybrid\'s battery with its tank, and charges it from the engine below full power', () => {
    const def = getVehicleDefinition('vector-h'), s = createVehicleState('vector-h'); s.batteryKwh = 0; s.fuelL = 60;
    requestService(s, 'stationary'); for (let t = 0; t < 40 && s.service.phase !== 'complete'; t += dt) stepVehicle(s, { ...ROLL, brake: 1 }, pumping(s));
    expect(s.service.phase).toBe('complete'); expect(s.batteryKwh).toBeCloseTo(def.batteryCapacityKwh, 2);
    s.batteryKwh = 0; s.speedMps = 30; for (let t = 0; t < 30; t += dt) stepVehicle(s, { ...ROLL, throttle: .2 });
    expect(s.batteryKwh).toBeGreaterThan(.2);
  });
  it('the truck backs up to a car that stopped behind it', () => {
    const s = createVehicleState('atlas-v16'); s.fuelL = 0; s.speedMps = 25; requestService(s, 'mobile');
    let t = 0, calls = 1;
    for (; t < 150 && s.service.phase !== 'complete'; t += dt) {
      const truck = stepSupportTruck(s, { carLateralM: 1.7, leftLimitM: -4.2, rightLimitM: 5.5 }, dt);
      stepVehicle(s, { ...ROLL, brake: t > 16 ? 1 : 0 }, { service: truck });
      if (s.service.phase === 'cancelled' && !s.service.cooldownS) { requestService(s, 'mobile'); calls++; }
    }
    expect(s.service.phase).toBe('complete'); expect(calls).toBeLessThanOrEqual(2);
  });
  it('a rival stops when it could not reach the station after the next one', () => {
    const rival = createCampaign({ carId: 'atlas-v16', vehicleIds: VEHICLES.map(v => v.id), seed: 5 }).rivals[0]!, stations = [100_000, 249_000];
    rival.progressM = 99_000; rival.vehicle.distanceM = 99_000; rival.energyUsed = .35; rival.energy = .5;
    expect(plannedStop(rival, stations, 400_000)).toBe(100_000);
    rival.energy = .8; expect(plannedStop(rival, stations, 400_000)).toBeNull();
    rival.energy = .2; rival.progressM = 40_000; expect(plannedStop(rival, stations, 400_000)).toBe(100_000);
    // Full, on a stretch no tank lasts: it drives on instead of standing at the pumps for good.
    rival.energy = 1; rival.progressM = 99_999; expect(plannedStop(rival, [100_000, 900_000], 1_000_000)).toBeNull();
  });
});

it.each([['meridian-h', 45], ['vesper-e', 80]] as const)('nitro adds speed at the top speed of %s', (id, gainKmh) => {
  const s = createVehicleState(id), full: VehicleInput = { throttle: 1, brake: 0, steer: 0, performanceMode: true };
  for (let t = 0; t < 90; t += dt) stepVehicle(s, full);
  const top = s.speedMps; let best = top; s.nitro = 100;
  for (let t = 0; t < 13; t += dt) { stepVehicle(s, { ...full, nitro: true }); best = Math.max(best, s.speedMps); }
  expect((best - top) * 3.6).toBeGreaterThan(gainKmh);
});

const META: RouteMetadata = { id: 'f', hash: 'f', lengthM: 943_900, availableLengthM: 943_900, complete: false, progressIsContinuous: true };
it('one refused jump of the road position does not stop race progress for good, and a far one stays refused', () => {
  const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }); c.progressM = c.validatedProgressM = 1000;
  const run = (seconds: number, offset: number) => { let s = 0; for (let t = 0; t < seconds; t += dt) { s += 30 * dt; stepCampaign(c, dt, { progressM: at + s + offset, speedMps: 30, onRoad: true }, META); } at += s; };
  let at = 1000; run(1, 0); expect(c.progressM).toBeCloseTo(at, 3);
  run(1, 6); expect(c.progressM).toBeCloseTo(at + 6, 3);
  const kept = c.progressM; run(3, 900); expect(c.progressM).toBe(kept);
});
it('traffic follows the local hour, not UTC', () => {
  const met = (utcHour: number) => { const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 3, startUtcMs: Date.UTC(2026, 6, 15, utcHour) }), m = { ...raceMetadata(META, 300_000), chapters: [], placeCheckpoints: [] }; let s = c.progressM = c.validatedProgressM = 300_000;
    for (let i = 0; i < 20 * 60 * 30; i++) { s += 40 / 30; stepCampaign(c, 1 / 30, { progressM: s, speedMps: 40, onRoad: true, lane: 5 }, m); } return c.traffic.serial; };
  const noon = met(19), afternoon = met(23), night = met(9);
  expect(afternoon).toBeGreaterThan(noon * .8); expect(night).toBeLessThan(noon * .8);
});

it('a rival near the player goes round a car standing in its lane of a two-way road', async () => {
  const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 9000, 1000, 0, 9000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = []; let chainage = 0;
  for (let z = 0; z <= 6000; z += 20) { const g = frame.toGlobal({ x: 0, y: 0, z }); if (points.length) chainage += geodesicDistance(points.at(-1)!, g); points.push({ ...g, chainage, width: 9, sourceId: 'f' }); }
  const route = new WorldRoute({ schemaVersion: 1, id: 'f', title: 'f', fullRouteComplete: false, elevationStatus: 'flat', sourceIds: ['f'], origin, points, undivided: true });
  const s = route.sample(2500), v = createVehicleState('atlas-v16', { x: s.x + 6, y: s.y + .51, z: s.z });
  const c = createCampaign({ carId: 'atlas-v16', vehicleIds: VEHICLES.map(x => x.id), seed: 7 }); c.progressM = c.validatedProgressM = 2500; c.traffic.density = 0;
  c.rivals.forEach((r, i) => { r.releaseS = i < 2 ? 0 : 1e6; });
  const broken = c.rivals[0]!, chaser = c.rivals[1]!; Object.assign(broken, { progressM: 3000, status: 'failed', lane: 0 }); Object.assign(chaser, { progressM: 2800, status: 'racing', lane: 0 });
  const physics = await PhysicsWorld.create(flat as never, null, v), agents = new PhysicalAgentCoordinator(physics, route, {});
  const meta = { ...raceMetadata({ ...META, lengthM: route.length, availableLengthM: route.length }, 750_000), placeCheckpoints: [], chapters: [] };
  for (let i = 0; i < 40 * 120 && chaser.progressM < 3150; i++) {
    const context: PhysicalAgentContext = { playerProgressM: 2500, elapsedS: c.elapsedS, routeMetadata: meta, environment: { grip: 1 } };
    agents.prepare(c.rivals, context); physics.step({ throttle: 0, brake: 1, steer: 0 }); agents.finish(c.rivals, context);
    stepCampaign(c, dt, { progressM: 2500, speedMps: 0, onRoad: true }, { ...meta, physicalRivalIds: agents.physicalRivalIds }); agents.synchronizeFar(c.rivals);
  }
  expect(chaser.progressM).toBeGreaterThan(3100); expect(chaser.vehicle.damage.structure).toBe(0); expect(broken.progressM).toBeCloseTo(3000, 0);
  physics.dispose();
});

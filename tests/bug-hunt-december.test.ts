/* eslint-disable @typescript-eslint/no-explicit-any -- reaches into the store's and planner's private parts */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PitPlanner } from '../src/ai/autopilot-pit';
import { validateWorldActors } from '../src/ai/world-actors';
import { DriveDirection } from '../src/app/drive-direction';
import { PhysicsWorld } from '../src/app/physics-world';
import { adoptRouteHash, migrateHopeSave } from '../src/app/race-route';
import { DEFAULT_BINDINGS, validateSettings } from '../src/app/settings';
import { createCampaign, drainCheckpointEvents, getStandings, stepCampaign } from '../src/race/campaign';
import { BrowserSaveStore, encodeSave } from '../src/storage';
import { nitroGauge } from '../src/ui/nitro-gauge';
import { compoundGrip, createVehicleState, getVehicleDefinition, IDLE_INPUT, requestService, sanitizeTuning, stepService, stepSupportTruck, stepVehicle, SUPPORT_TRUCK, VEHICLE_FIXED_DT as dt, type VehicleInput, type VehicleState } from '../src/vehicles';
import { LocalFrame } from '../src/world/geodesy';
import { stallLimited, withoutWaiting, withRetries } from '../src/world/steady-fetch';

// Regressions found by the bug hunt of 25 December 2026. Synthetic roads are test geometry only.
const flat = { positions: new Float32Array([-2000, 0, -2000, 2000, 0, -2000, -2000, 0, 6000, 2000, 0, 6000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; vi.useRealTimers(); });
async function world(car: string, speed: number, edit?: (s: VehicleState) => void) {
  const s = createVehicleState(car, { x: 0, y: .7, z: 0 }); s.speedMps = speed; edit?.(s);
  const w = await PhysicsWorld.create(flat, null, s); owned.push(w); return w;
}
const run = (w: PhysicsWorld, seconds: number, input: VehicleInput, env = {}) => { for (let i = 0; i < seconds / dt; i++) w.step(input, env); };

describe('G05/G07 the car', () => {
  it('moves a tyre from its dry to its wet grip without a step', () => {
    for (const compound of ['road', 'sport', 'all-weather'] as const) for (let grip = 1; grip > .5; grip -= .01) expect(Math.abs(compoundGrip(compound, grip) - compoundGrip(compound, grip - .01))).toBeLessThan(.012);
    expect(compoundGrip('sport', 1)).toBe(1); expect(compoundGrip('all-weather', 1)).toBeCloseTo(.91); expect(compoundGrip('all-weather', .7)).toBeCloseTo(1.12); expect(compoundGrip('sport', .7)).toBeCloseTo(.94);
  });
  it('works the handbrake on the rear wheels alone', async () => {
    // On a slippery road the rear axle can hold only its own share, wherever the pedal's balance is set.
    const slowed = async (input: Partial<VehicleInput>, brakeBias: number) => { const w = await world('northstar-rs', 30, v => { v.tuning.brakeBias = brakeBias; }); run(w, 1, { ...IDLE_INPUT, ...input }, { grip: .35 }); return 30 - w.state.speedMps; };
    const [hand, forward, foot] = [await slowed({ handbrake: true }, .5), await slowed({ handbrake: true }, .72), await slowed({ brake: 1 }, .62)];
    expect(hand).toBeCloseTo(forward, 3); expect(hand).toBeGreaterThan(.3); expect(hand).toBeLessThan(foot * .75);
  });
  it('gives a hybrid at rest no more launch force than it is tuned for', () => {
    const pulled = (power: number) => { const s = createVehicleState('vector-h'); s.tuning = sanitizeTuning({ ...s.tuning, power }); let most = 0; for (let t = 0; t < .5; t += dt) { stepVehicle(s, { ...IDLE_INPUT, throttle: 1 }); most = Math.max(most, s.accelerationMps2); } return most; };
    expect(pulled(.85)).toBeLessThanOrEqual(pulled(1.12));
  });
  it('spends no nitro at the rev limit, and says why', () => {
    const s = createVehicleState('atlas-v16'), def = getVehicleDefinition('atlas-v16');
    s.speedMps = def.boostedEnvelopeMps + 1; s.nitro = 80; stepVehicle(s, { ...IDLE_INPUT, throttle: 1, nitro: true });
    expect(s.nitroActive).toBe(false); expect(s.nitro).toBeGreaterThanOrEqual(80);
    s.speedMps = 40; s.engineRpm = def.redlineRpm * 1.05;
    expect(nitroGauge(s, { held: true, throttleHeld: true })).toMatchObject({ state: 'blocked', label: 'NITRO · REV LIMIT' });
  });
  it('leaves reverse on the lightest gas a thumb can give', () => {
    const d = new DriveDirection(); for (let t = 0; t < .5; t += dt) d.apply({ throttle: 0, brake: 1 }, 0, dt); expect(d.reverse).toBe(true);
    expect(d.apply({ throttle: .3, brake: 0 }, 0, dt)).toEqual({ throttle: .3, brake: 0, reverse: false });
  });
  it('loses the support truck when the car backs away from it, and says so', () => {
    const s = createVehicleState('atlas-v16'), road = { carLateralM: 1.8, leftLimitM: -5.5, rightLimitM: 7 }; s.fuelL = 20; requestService(s, 'mobile');
    const drive = (seconds: number, speed: number, until = '') => { for (let t = 0; t < seconds && s.service.phase !== until; t += dt) { s.speedMps = speed; const partner = stepSupportTruck(s, road, dt); stepService(s, { service: partner }, dt); expect(s.service.truck?.speedMps ?? 0).toBeGreaterThanOrEqual(-SUPPORT_TRUCK.reverseMps - 1e-9); } };
    drive(90, 20, 'transferring'); expect(s.service.phase).toBe('transferring');
    drive(20, 0); if (s.service.phase === 'transferring') s.fuelL = 20;
    const before = s.fuelL; drive(12, -8);
    expect(s.service.phase).toBe('cancelled'); expect(s.fuelL).toBeLessThan(before + 40);
  });
  it('forgets one car\'s thirst when the autopilot drives another', () => {
    const planner = new PitPlanner() as any, a = createVehicleState('atlas-v16'), b = createVehicleState('aurora-e');
    for (let m = 0; m <= 20_000; m += 100) { a.fuelUsedL = m * .002; planner.observe(a, m); }
    expect(planner.usePerM(a)).toBeCloseTo(.002, 4);
    planner.reset(); expect(planner.usePerM(b)).toBe(new PitPlanner().usePerM(b)); expect(planner.usePerM(b)).toBeLessThan(.002);
  });
});

const META = { id: 'fixture', hash: 'a', lengthM: 100_000, availableLengthM: 100_000, complete: false, progressIsContinuous: true };
const at = (progressM: number) => ({ progressM, speedMps: 30, onRoad: true });
describe('G08/G14 the race', () => {
  it('places a player who has driven back where the car is', () => {
    const c = createCampaign({ carId: 'atlas-v16', vehicleIds: ['atlas-v16'], seed: 1 }); c.progressM = 5000; c.validatedProgressM = 20_000;
    c.rivals.forEach((r, i) => { r.status = 'racing'; r.progressM = 6000 + i; });
    expect(getStandings(c).at(-1)!.id).toBe('player');
  });
  it.each([[9_999.9, 25_000, 10_000], [19_999.9, 25_000, 20_000], [24_999.9, 25_000, null]] as const)('takes a run saved with 25 km checkpoints over to 10 km ones at %d m', (from, next, reached) => {
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }); c.progressM = c.validatedProgressM = from; c.nextCheckpointM = next;
    stepCampaign(c, dt, at(from + .2), META);
    expect(drainCheckpointEvents(c).map(e => e.progressM)).toEqual(reached === null ? [] : [reached]);
    expect(c.nextCheckpointM % 10_000).toBe(0); expect(c.nextCheckpointM).toBeGreaterThan(c.validatedProgressM);
  });
  it('keeps the race\'s voices out of a free drive, an older save of one included', () => {
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }); c.progressM = c.validatedProgressM = 999.9;
    stepCampaign(c, dt, at(1000.1), { ...META, chapters: [{ id: 'canyon-run', startM: 1000 }] });
    expect(c.story.visible).toBe(false); expect(drainCheckpointEvents(c).map(e => e.kind)).toEqual(['chapter']);
    c.story.visible = true; stepCampaign(c, dt, at(1000.3), META); expect(c.story.visible).toBe(false);
  });
});

describe('G16 saves', () => {
  it('moves traffic, police, the helicopter and the support truck of a Hope save with the player', () => {
    const own = { lat: 49.3, lon: -123.1, height: 0 }, shared = { lat: 50.5, lon: -119, height: 0 }, from = new LocalFrame(own), to = new LocalFrame(shared);
    const car = (x: number) => { const v = createVehicleState('atlas-v16', { x, y: 1, z: 40 }); v.heading = 1; return v; }, vehicle = car(5) as any, police = car(30);
    vehicle.service.truck = { gapM: 0, speedMps: 0, side: -1, lateralM: 0, x: 8, y: 1, z: 44, heading: 1, boom: 0 };
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }) as any; c.datasetId = 'hope'; c.routeHash = 'h';
    c.worldActors = { ground: [{ vehicle: police }], helicopter: { position: { x: 0, y: 80, z: 0 }, home: { x: 9, y: 80, z: 0 }, velocity: { x: 20, y: 0, z: 0 }, heading: Math.PI / 2 } };
    const out = migrateHopeSave({ datasetId: 'hope', campaign: c, vehicle } as any, { id: 'hope', data: { origin: own } } as any, { route: { id: 'race', frame: to } as any, routeHash: 'r' }) as any;
    const near = (a: any, b: any) => { const g = to.toGlobal(a), h = from.toGlobal(b); expect(Math.hypot((g.lat - h.lat) * 111_000, (g.lon - h.lon) * 72_000, g.height - h.height)).toBeLessThan(.01); };
    near(out.vehicle.position, vehicle.position); near(out.campaign.worldActors.ground[0].vehicle.position, police.position);
    near(out.campaign.worldActors.helicopter.position, { x: 0, y: 80, z: 0 }); near(out.campaign.worldActors.helicopter.home, { x: 9, y: 80, z: 0 });
    near(out.vehicle.service.truck, { x: 8, y: 1, z: 44 }); expect(out.vehicle.service.truck.heading).toBeCloseTo(out.vehicle.heading);
    const { velocity, heading } = out.campaign.worldActors.helicopter; expect(Math.atan2(velocity.x, velocity.z)).toBeCloseTo(heading, 3);
  });
  it('keeps trailer articulation while rotating its world velocities into the joined race frame', () => {
    const own = { lat: 49.3, lon: -123.1, height: 0 }, shared = { lat: 50.5, lon: -119, height: 0 };
    const transform = new LocalFrame(own).transformTo(new LocalFrame(shared));
    const tractor = createVehicleState('traffic-semi', { x: 30, y: 2, z: 44 });
    const relative = [0, .2, -8, 0, 0, 0, 1], speed = { x: 20, y: 1, z: 3 }, spin = { x: .1, y: .3, z: -.2 }, springs = [.01,.02,.03,.04];
    tractor.trailerPoses = [...relative, speed.x, speed.y, speed.z, spin.x, spin.y, spin.z, ...springs];
    tractor.hitches = [0, 0, 0, spin.y];
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }) as any;
    c.worldActors = { ground: [{ vehicle: tractor }], helicopter: null };
    const out = migrateHopeSave({ datasetId: 'hope', campaign: c, vehicle: createVehicleState('atlas-v16') } as any, { id: 'hope', data: { origin: own } } as any, { route: { id: 'race', frame: new LocalFrame(shared) } as any, routeHash: 'r' }) as any;
    const rig = out.campaign.worldActors.ground[0].vehicle, v = transform.direction(speed), w = transform.direction(spin);
    expect(rig.trailerPoses).toEqual([...relative, v.x, v.y, v.z, w.x, w.y, w.z, ...springs]);
    expect(rig.hitches).toEqual([0, 0, 0, w.y]);
    expect(tractor.trailerPoses).toEqual([...relative, speed.x, speed.y, speed.z, spin.x, spin.y, spin.z, ...springs]);
  });
  it('carries saved displaced cargo and props into the joined world frame, including their motion', () => {
    const own = { lat: 49.3, lon: -123.1, height: 0 }, shared = { lat: 50.5, lon: -119, height: 0 }, to = new LocalFrame(shared), transform = new LocalFrame(own).transformTo(to);
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 });
    const p = { x: 14, y: 1, z: 80 }, q = { x: 0, y: .6, z: 0, w: .8 }, speed = { x: 1, y: 3, z: -5 }, spin = { x: .2, y: -.1, z: .3 };
    c.surroundings = { at: 10, walls: [], trees: [], land: [], cargo: [{ ...p, kind: 2, q, velocity: speed, spin }], props: [['gate-1', { at: p, turn: q, crush: .25, velocity: speed, spin }]] };
    const original = structuredClone(c.surroundings);
    const out = migrateHopeSave({ datasetId: 'hope', campaign: c, vehicle: createVehicleState('atlas-v16') } as any, { id: 'hope', data: { origin: own } } as any, { route: { id: 'race', frame: to } as any, routeHash: 'r' }) as any;
    // The original fixture intentionally shares objects between cargo and props.
    // Both must be transformed exactly once without changing the original save.
    const at = transform.point(p), turn = transform.rotation(q), velocity = transform.direction(speed), angular = transform.direction(spin);
    expect(out.campaign.surroundings.cargo).toEqual([{ ...at, kind: 2, q: turn, velocity, spin: angular }]);
    expect(out.campaign.surroundings.props).toEqual([['gate-1', { at, turn, crush: .25, velocity, spin: angular }]]);
    expect(c.surroundings).toEqual(original);
  });
  it('keeps a saved wall impact at the same world location and rotates its strike direction', () => {
    const own = { lat: 49.3, lon: -123.1, height: 0 }, shared = { lat: 50.5, lon: -119, height: 0 }, to = new LocalFrame(shared), transform = new LocalFrame(own).transformTo(to);
    const c = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 });
    const hit = { x: 14, y: 1, z: 80, nx: .6, nz: .8, dv: 12, material: 'brick' as const };
    c.surroundings = { at: 10, walls: [hit], trees: [], land: [], props: [] };
    const out = migrateHopeSave({ datasetId: 'hope', campaign: c, vehicle: createVehicleState('atlas-v16') } as any, { id: 'hope', data: { origin: own } } as any, { route: { id: 'race', frame: to } as any, routeHash: 'r' }) as any;
    const at = transform.point(hit), n = transform.direction({ x: hit.nx, y: 0, z: hit.nz });
    expect(out.campaign.surroundings.walls).toEqual([{ ...hit, ...at, nx: n.x, nz: n.z }]);
  });
  it('opens the backup when this world refuses the newer save, and then does not keep the refused one in its place', async () => {
    const vehicle = createVehicleState('atlas-v16'), save = (routeHash: string) => encodeSave({ schemaVersion: 1, releaseId: 'x', datasetId: 'race', routeHash, campaign: { ...createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }), datasetId: 'race', routeHash }, vehicle, globalPosition: { lat: 49, lon: -123, height: 0 }, settingsRef: 'settings:v1' } as any);
    const strange = await save('b'.repeat(64)), good = await save('a'.repeat(64)), store = new BrowserSaveStore('x') as any; store.pair = async () => ({ current: strange, backup: good });
    const accept = (s: any) => adoptRouteHash(s, ['a'.repeat(64)]);
    const result = await store.load({ datasetId: 'race' }, accept); expect(result.usedBackup).toBe(true); expect(result.snapshot.routeHash).toBe('a'.repeat(64)); expect(store.refused).toBe(strange);
    store.pair = async () => ({ current: strange, backup: null }); await expect(store.load({ datasetId: 'race' }, accept)).rejects.toThrow(/another version/);
  });
  it('accepts a car in the outermost lane of the widest road', () => {
    const actor = { id: 'a', kind: 'civilian', model: 'sedan', vehicle: createVehicleState('traffic-sedan'), direction: 1, lane: 0, status: 'cruising', active: true, emergencyLights: false, transportFarPose: false, history: [], progressM: 80_000, bornS: 0, targetSpeedMps: 25, initialTargetSpeedMps: 25, lastImpactS: 0, lightPhaseS: 0, damageRecorded: 0 };
    const state = (laneOffsetM: number) => ({ schemaVersion: 1, history: [], rng: 1, serial: 1, elapsedS: 0, nextDispatchS: 0, nextAircraftS: 0, retired: 0, rejectedSpawns: 0, helicopter: null, ground: [{ ...actor, laneOffsetM }] });
    expect(() => validateWorldActors(state(-30.1))).not.toThrow(); expect(() => validateWorldActors(state(-41))).toThrow(/presentation/);
  });
});

describe('G24 key bindings', () => {
  it('keeps every usable key of a save with one bad entry, and never runs out of spare keys', () => {
    const kept = validateSettings({ version: 1, bindings: { ...DEFAULT_BINDINGS, throttle: 'KeyI', camera: 'F13' } }).bindings;
    expect(kept.throttle).toBe('KeyI'); expect(kept.camera).toBe('KeyV');
    // A first-version save whose own choices take every letter the spare list used to have.
    const taken = { throttle: 'KeyH', brake: 'KeyB', left: 'KeyG', right: 'KeyX', nitro: 'KeyZ', performance: 'KeyN', cruise: 'KeyM', targetUp: 'KeyJ', targetDown: 'KeyK', service: 'KeyU', gearUp: 'KeyI', gearDown: 'KeyO', camera: 'KeyY', pause: 'Escape', photo: 'KeyR', limiter: 'Space' };
    const upgraded = validateSettings({ version: 1, bindings: taken }).bindings;
    expect(upgraded).toMatchObject(taken); expect(new Set(Object.values(upgraded)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
  });
});

describe('G22 downloads', () => {
  it('gives up a server that stops sending, before or in the middle of its answer, and tries again', async () => {
    const silent = stallLimited((() => new Promise(() => undefined)) as typeof fetch, 20); await expect(silent('/x')).rejects.toMatchObject({ name: 'TimeoutError' });
    const half = stallLimited((async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); } }))) as typeof fetch, 20);
    await expect((await half('/x')).arrayBuffer()).rejects.toMatchObject({ name: 'TimeoutError' });
    let tries = 0; const load = async () => { if (++tries < 3) throw new TypeError('Failed to fetch'); return 'road'; };
    expect(await withRetries(load, [1, 1])).toBe('road'); tries = -9; await expect(withRetries(load, [1, 1])).rejects.toThrow('Failed');
    await expect(withRetries(async () => { tries++; throw new Error('World package checksum mismatch'); }, [1, 1])).rejects.toThrow('checksum');
  });
  it('passes a slow download that keeps coming', async () => {
    const slow = stallLimited((async () => new Response(new ReadableStream({ async start(c) { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 15)); c.enqueue(new Uint8Array([i])); } c.close(); } }))) as typeof fetch, 60);
    expect([...new Uint8Array(await (await slow('/x')).arrayBuffer())]).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('does not hold the road up for its scenery', async () => {
    expect(await withoutWaiting(new Promise(() => undefined), 10)).toBeNull(); expect(await withoutWaiting(Promise.resolve(7), 10)).toBe(7);
  });
});

import { describe, expect, it } from 'vitest';
import { AIR_GUIDED_TIMING, assignRoles, chaseSpeedMps, holdsLane, leftBehind, mayPaceLane, responseModel, RESPONSE_TIMING, yieldNoticeM } from '../src/ai/police-driving';
import { createHelicopter, HELICOPTER_LIMITS, stepHelicopter } from '../src/ai/helicopter';
import { createPursuit, speedingOffences, stepPursuit, wantedMessage } from '../src/ai/pursuit';
import { importReplay } from '../src/race/replay';
import { createWeather } from '../src/race/weather';
import type { PlayerTelemetry, PursuitState } from '../src/race/types';

// The stronger, still fair, police response: who comes, how soon, what each may do. G11, D39.
const DT = 1 / 120, LIMIT = 27.8;
const player = (speedMps: number, over: Partial<PlayerTelemetry> = {}): PlayerTelemetry => ({ progressM: 0, speedMps, distanceDeltaM: 0, ...over });
const run = (state: PursuitState, seconds: number, telemetry: PlayerTelemetry, from = 0) => { for (let i = 0; i < seconds / DT; i++) stepPursuit(state, DT, from + i * DT, telemetry, true, LIMIT); };

describe('calling the police', () => {
  it('counts far over the limit as more than one offence, so a very fast car is chased within seconds', () => {
    expect([1.6, 1.99, 2, 3.4, 9].map(x => speedingOffences(LIMIT * x, LIMIT))).toEqual([1, 1, 2, 3, 3]);
    const fast = createPursuit('balanced'); run(fast, 3.2, player(110)); expect(fast.requestedGroundUnits).toBe(1);
    const modest = createPursuit('balanced'); run(modest, 3.2, player(LIMIT * 1.6)); expect(modest.requestedGroundUnits).toBe(0); expect(modest.wanted!.offences).toBe(1);
  });
  it('after an escape a patrol cannot restart the chase at once, and a new chase replaces the old message', () => {
    const state = createPursuit('balanced'); state.heat = 0; state.wanted!.graceS = 12; state.wanted!.serial = 4; state.wanted!.lastEvent = 'escaped';
    expect(wantedMessage(state)).toMatch(/lost the police/);
    run(state, 11.5, player(38, { raceIncident: true })); expect(state.requestedGroundUnits).toBe(0); expect(wantedMessage(state)).toMatch(/lost the police/);
    run(state, 5, player(38, { raceIncident: true }), 11.5); expect(state.requestedGroundUnits).toBeGreaterThan(0);
    expect(state.wanted!.lastEvent).toBe('chase'); expect(state.wanted!.serial).toBeGreaterThan(4); expect(wantedMessage(state)).toMatch(/police are after you/);
  });
});

describe('who answers', () => {
  const call = { called: true, quarryMps: 40, heat: 25, roadGrip: 1, riders: 0, units: 1, pick: .8, kind: .9 };
  it('sends ordinary cars to an ordinary chase and fast ones once the player outruns those', () => {
    expect(responseModel(call)).toBe('police-sedan'); expect(responseModel({ ...call, pick: .2 })).toBe('police-electric');
    expect(responseModel({ ...call, quarryMps: 90 })).toBe('police-interceptor'); expect(responseModel({ ...call, heat: 60 })).toBe('police-interceptor');
    expect(responseModel({ ...call, called: false, quarryMps: 90, kind: 0 })).toBe('police-sedan');
  });
  it('sends riders on a dry or damp road only, one for every three units', () => {
    const rider = { ...call, kind: .1 }; expect(responseModel(rider)).toBe('police-motorcycle');
    expect(responseModel({ ...rider, roadGrip: .5 })).toBe('police-sedan'); expect(responseModel({ ...rider, riders: 1, units: 5 })).toBe('police-sedan'); expect(responseModel({ ...rider, riders: 1, units: 6 })).toBe('police-motorcycle');
  });
  it('joins sooner on the harder settings and with the helicopter up', () => {
    expect(RESPONSE_TIMING.relaxed.firstS).toBeGreaterThan(RESPONSE_TIMING.balanced.firstS); expect(RESPONSE_TIMING.balanced.firstS).toBeGreaterThan(RESPONSE_TIMING.relentless.firstS); expect(AIR_GUIDED_TIMING).toBeLessThan(1);
  });
});

describe('what each unit does', () => {
  it('one unit slows in front with another on the tail; two only with the helicopter or a large chase; never a rider', () => {
    const units = [{ id: 'a', gapM: 40 }, { id: 'b', gapM: -120 }, { id: 'c', gapM: -160 }, { id: 'r', gapM: -80, rider: true }];
    const pacing = (mayPace: boolean, mayBox = false, list = units) => [...assignRoles(list, mayPace, mayBox)].filter(([, part]) => part.role === 'pace').map(([id, part]) => id + part.rank);
    expect(pacing(false, true)).toEqual([]); expect(pacing(true)).toEqual(['b0']); expect(pacing(true, true)).toEqual(['b0', 'c1']); expect(pacing(true, false, units.slice(1))).toEqual([]);
  });
  it('moves in front only with time for the player to react, more the faster they come', () => {
    expect(mayPaceLane(25, 30, 30)).toBe(false); expect(mayPaceLane(60, 30, 30)).toBe(true);
    // 90 m/s against 50: 40 m/s of closing takes ten seconds' notice.
    expect(mayPaceLane(380, 90, 50)).toBe(false); expect(mayPaceLane(420, 90, 50)).toBe(true);
    for (const closing of [5, 20, 40, 60]) { let ahead = 31; while (!mayPaceLane(ahead, 40 + closing, 40)) ahead++; expect(ahead / closing, `${closing}`).toBeGreaterThan(4); }
  });
  it('stays put in front of a fast car about to pass, and may move again with one far off or as slow as itself', () => {
    expect(holdsLane(200, 110, 60)).toBe(true); expect(holdsLane(800, 110, 60)).toBe(false); expect(holdsLane(40, 45, 42)).toBe(false); expect(holdsLane(-20, 110, 60)).toBe(false);
    // Between them the two rules leave no moment in which a unit in front may cut across a car that is nearly there.
    for (let ahead = 31; ahead < 900; ahead += 10) for (const quarry of [60, 90, 120]) expect(holdsLane(ahead, quarry, 40) && mayPaceLane(ahead, quarry, 40)).toBe(false);
  });
  it('a unit waiting ahead gets going sooner for a faster car, and sooner still when told from the air', () => {
    const wait = { role: 'hold' as const, rank: 0, bumpersM: 5, speedMps: 28, topMps: 90, patrolMps: 28, inSight: true };
    expect(chaseSpeedMps({ ...wait, gapM: -700, quarryMps: 40 })).toBe(28); expect(chaseSpeedMps({ ...wait, gapM: -700, quarryMps: 100 })).toBeCloseTo(80, 6);
    expect(chaseSpeedMps({ ...wait, gapM: -950, quarryMps: 100 })).toBe(28); expect(chaseSpeedMps({ ...wait, gapM: -950, quarryMps: 100, leadS: 11 })).toBeCloseTo(80, 6);
    // Never faster than its own car: no hidden catch-up.
    expect(chaseSpeedMps({ ...wait, role: 'tail', gapM: 5000, quarryMps: 120 })).toBe(90);
  });
  it('a unit that cannot match the car drops out, one that can stays on', () => {
    expect(leftBehind(1000, 110, 85, 90)).toBe(true); expect(leftBehind(1000, 60, 70, 90)).toBe(false); expect(leftBehind(1400, 60, 50, 90)).toBe(true); expect(leftBehind(700, 120, 85, 90)).toBe(false);
  });
  it('traffic hears a fast siren from further off', () => { expect(yieldNoticeM('traffic-3', 80)).toBeGreaterThan(yieldNoticeM('traffic-3', 30) * 2); });
});

describe('the helicopter', () => {
  const chase = (speedMps: number, seconds: number, ground: (x: number, z: number) => number | undefined = () => 0) => {
    const air = createHelicopter('air-1', { x: 0, y: 70, z: -600 }, { heading: 0, speedMps: 60 }); let z = 0, fastest = 0, climb = 0, seen = 0;
    for (let i = 0; i < seconds / DT; i++) {
      z += speedMps * DT; stepHelicopter(air, DT, { playerPosition: { x: 0, y: 0, z }, playerVelocity: { x: 0, y: 0, z: speedMps }, requested: true, terrainHeightAt: ground, lineOfSight: () => true });
      fastest = Math.max(fastest, Math.hypot(air.velocity.x, air.velocity.z)); climb = Math.max(climb, Math.abs(air.velocity.y)); if (air.lineOfSight) seen++;
    }
    return { air, gap: z - air.position.z, fastest, climb, seen: seen * DT };
  };
  it('keeps a car at 250 km/h in view, inside its own limits', () => {
    const { air, gap, fastest, climb, seen } = chase(70, 60); expect(air.phase).toBe('tracking'); expect(Math.abs(gap)).toBeLessThan(250); expect(seen).toBeGreaterThan(50);
    expect(fastest).toBeLessThanOrEqual(HELICOPTER_LIMITS.speedMps + 1e-6); expect(climb).toBeLessThanOrEqual(HELICOPTER_LIMITS.climbMps + 1e-6);
  });
  it('loses a car at 430 km/h: no hidden catch-up', () => { expect(chase(120, 60).gap).toBeGreaterThan(1000); });
  it('climbs over rising ground in its way and never flies into it', () => {
    const hill = (_x: number, z: number) => Math.max(0, Math.min(180, (z - 1500) * .12)), { air } = chase(45, 90, hill);
    expect(air.phase).not.toBe('disabled'); expect(air.position.y).toBeGreaterThan(hill(0, air.position.z) + 30);
  });
  it('is recorded in a replay at its top speed, and a faster one is refused', () => {
    const frame = (timeS: number, speed: number) => ({ timeS, worldUtcMs: 1_700_000_000_000 + timeS * 1000, progressM: timeS * 90, season: 'summer' as const, weather: createWeather(7, 'summer', 'clear'), events: [], vehicles: [],
      aircraft: [{ id: 'air-1', position: { x: 0, y: 90, z: timeS * speed }, velocity: { x: 0, y: HELICOPTER_LIMITS.climbMps, z: speed }, heading: 0, bankRad: 0, rotorAngleRad: 1, rotorSpeedRadS: 36, phase: 'tracking' as const, searchlight: true, lineOfSight: true }] });
    const load = (speed: number) => importReplay(JSON.stringify({ version: 1 as const, datasetId: 'police-response', routeHash: 'police-response-hash', capacity: 20, sampleHz: 10, frames: [frame(0, speed), frame(1, speed)] }), 'police-response', 'police-response-hash');
    expect(load(HELICOPTER_LIMITS.speedMps).frames).toHaveLength(2); expect(() => load(HELICOPTER_LIMITS.speedMps + 20)).toThrow(/aircraft/);
  });
});

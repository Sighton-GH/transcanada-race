import { describe, expect, it } from 'vitest';
import { createCampaign, stepCampaign, setPaused, getStandings, drainCheckpointEvents, restoreCheckpoint, skipStory, completeFinale } from '../src/race/campaign';
import { createPursuit, stepPursuit } from '../src/ai/pursuit';
import { migrateRival, visibleRivals } from '../src/ai/rivals';
import { createDirector, stepDirector } from '../src/race/director';
import { createWeather } from '../src/race/weather';
import { ReplayRecorder, sampleReplay, importReplay, stepPlayback } from '../src/race/replay';
import { VEHICLES } from '../src/vehicles';
import type { CampaignState, PlayerTelemetry, RouteMetadata } from '../src/race/types';
import type { ReplayFrame } from '../src/race/replay';
// Explicit synthetic route fixture, never packaged as geographic production data.
const route: RouteMetadata = { id: 'synthetic-unit-fixture', hash: 'fixture-sha', lengthM: 1_000_000, availableLengthM: 1_000_000, complete: true, progressIsContinuous: true, region: 'Coastal British Columbia' };
const carId = VEHICLES[0]!.id;
const options = { carId, vehicleIds: VEHICLES.map(v => v.id), seed: 1234, startUtcMs: Date.UTC(2026, 5, 21, 14) };
const telemetry = (progressM = 0, speedMps = 0): PlayerTelemetry => ({ progressM, speedMps, onRoad: true, damage: 0, energyFraction: 1 });
function enterFinale(state: CampaignState, world: RouteMetadata): void {
  state.progressM = 99.4; state.validatedProgressM = 99.4;
  stepCampaign(state, 1 / 120, { ...telemetry(99.7, 36), calgaryArrival: approachArrival }, world);
  expect(state.status).toBe('finale');
}
function qualifyInBay(state: CampaignState, world: RouteMetadata): void {
  stepCampaign(state, 1 / 120, { ...telemetry(99.7, 0), calgaryArrival: arrival }, world);
}
const bay = { centre: { x: 3, y: 2, z: 9 }, heading: Math.PI / 2 };
const arrival = { centre: bay.centre, velocity: { x: 0, y: 0, z: 0 }, groundedWheels: 4, destroyed: false, damaged: false };
const approachArrival = { ...arrival, velocity: { x: 36, y: 0, z: 0 } };
function drive(state: CampaignState, seconds: number, speedMps = 30, world = route): void {
  const dt = 1 / 120;
  for (let i = 0; i < Math.round(seconds / dt); i++) stepCampaign(state, dt, telemetry(state.progressM + speedMps * dt, speedMps), world);
}
describe('campaign clock, checkpoints and completion', () => {
  it('has 16 stable race identities with unique bios and full shared vehicle state', () => {
    const state = createCampaign(options);
    expect(state.rivals).toHaveLength(15);
    expect(new Set(state.rivals.map(r => r.id)).size).toBe(15);
    expect(new Set(state.rivals.map(r => r.bio)).size).toBe(15);
    expect(state.rivals.every(r => r.vehicle.definitionId === r.carId)).toBe(true);
    expect(getStandings(state)).toHaveLength(16);
  });
  it('advances precisely by active time and freezes all simulation when paused', () => {
    const state = createCampaign(options);
    drive(state, 2);
    expect(state.elapsedS).toBeCloseTo(2, 10);
    expect(state.worldUtcMs - state.startUtcMs).toBeCloseTo(2000, 4);
    setPaused(state, true); const snapshot = structuredClone(state);
    drive(state, 1);
    expect(state).toEqual(snapshot);
    setPaused(state, false); drive(state, 1);
    expect(state.elapsedS).toBeCloseTo(3, 10);
  });
  it('requires physical continuous chainage and rejects a progress teleport', () => {
    const state = createCampaign(options);
    stepCampaign(state, 1 / 120, telemetry(500_000, 30), route);
    expect(state.progressM).toBe(0); expect(state.validatedProgressM).toBe(0);
    expect(state.checkpointEvents).toHaveLength(0); expect(state.status).toBe('racing');
  });
  it('emits the exact 10 km checkpoint once, plus a genuine supplied chapter marker', () => {
    const state = createCampaign(options);
    state.progressM = 9_999.9; state.validatedProgressM = 9_999.9;
    stepCampaign(state, 1 / 120, telemetry(10_000.1, 30), { ...route, chapters: [{ id: 'pacific-launch', startM: 0 }, { id: 'canyon-run', startM: 10_000 }] });
    const events = drainCheckpointEvents(state);
    expect(events.map(e => [e.kind, e.progressM])).toEqual([['interval', 10_000], ['chapter', 10_000]]);
    drive(state, 1); expect(drainCheckpointEvents(state)).toHaveLength(0);
    expect(state.nextCheckpointM).toBe(20_000);
  });
  it('moves a run saved on the old 25 km checkpoints to the next 10 km mark', () => {
    const state = createCampaign(options);
    Object.assign(state, { progressM: 31_000, validatedProgressM: 31_000, checkpointM: 25_000, nextCheckpointM: 50_000 });
    stepCampaign(state, 1 / 120, telemetry(31_000.2, 30), route);
    expect(state.nextCheckpointM).toBe(40_000);
    expect(drainCheckpointEvents(state)).toHaveLength(0);
  });
  it('labels an offset excerpt checkpoint by its canonical station without changing saved local progress', () => {
    const offsetM = 68076.92307692308, seamM = 70000 - offsetM;
    const world = { ...route, complete: false, lengthM: 3846.15384615384, availableLengthM: 3846.15384615384, canonicalChainageOffsetM: offsetM };
    const state = createCampaign({ ...options, canonicalChainageOffsetM: offsetM });
    expect(state.nextCheckpointM).toBe(seamM);
    state.progressM = state.validatedProgressM = seamM - .3;
    const near = state.rivals[0]!;
    near.status = 'racing'; near.progressM = seamM + .05;
    const nearWorld = { ...world, physicalRivalIds: new Set([near.id]) };
    stepCampaign(state, 1 / 120, telemetry(seamM - .1, 30), nearWorld);
    expect(state.checkpointEvents).toEqual([]);
    expect(near.checkpointM).toBe(seamM);
    expect(near.history.at(-1)).toMatchObject({ kind: 'checkpoint', detail: '70 km checkpoint.' });
    stepCampaign(state, 1 / 120, telemetry(seamM + .1, 30), nearWorld);
    expect(drainCheckpointEvents(state)).toEqual([{ id: 'km-70', kind: 'interval', progressM: seamM, elapsedS: 2 / 120 }]);
    const restored = restoreCheckpoint(state, 1);
    expect(restored.checkpointM).toBe(seamM);
    expect(restored.nextCheckpointM).toBe(80000 - offsetM);
    setPaused(restored, false);
    stepCampaign(restored, 1 / 120, telemetry(seamM - .1, -30), nearWorld);
    stepCampaign(restored, 1 / 120, telemetry(seamM + .1, 30), nearWorld);
    expect(drainCheckpointEvents(restored)).toEqual([]);
  });
  it('never overwrites a safe checkpoint when destroyed on the crossing tick', () => {
    const state = createCampaign(options); state.progressM = 24_999.9; state.validatedProgressM = 24_999.9;
    stepCampaign(state, 1 / 120, { ...telemetry(25_000.1, 30), damage: 1, totalled: true, collisionSeverity: 1 }, route);
    expect(state.status).toBe('restart-required'); expect(state.checkpointM).toBe(0);
    expect(drainCheckpointEvents(state)).toHaveLength(0);
  });
  it('does not convert an incomplete geographic excerpt into a campaign finish', () => {
    const state = createCampaign(options);
    const excerpt = { ...route, lengthM: 100, availableLengthM: 100, complete: false, calgaryBoardingBay: bay };
    state.progressM = 99.4; state.validatedProgressM = 99.4;
    stepCampaign(state, 1 / 120, { ...telemetry(99.7, 36), calgaryArrival: approachArrival }, excerpt);
    expect(state.status).toBe('coverage-end'); expect(state.finishRank).toBeNull(); expect(state.paused).toBe(true);
    expect(() => completeFinale(state)).toThrow(/valid trigger/);
  });
  it.each([99.995, 100.005])('rejects a complete route with mismatched available length %s before stepping', availableLengthM => {
    const state = createCampaign(options);
    const snapshot = structuredClone(state);
    const short = { ...route, lengthM: 100, availableLengthM, calgaryBoardingBay: bay };
    expect(() => stepCampaign(state, 1 / 120, telemetry(), short)).toThrow(/matching canonical and available lengths/);
    expect(state).toEqual(snapshot);
  });
  it('requires validated full traversal and 60 sustained qualifying rest ticks before finish', () => {
    const state = createCampaign(options); const short = { ...route, lengthM: 100, availableLengthM: 100, calgaryBoardingBay: bay };
    enterFinale(state, short);
    expect(state.checkpointEvents.filter(event => event.kind === 'finale')).toHaveLength(1);
    expect(state.finishRank).toBeNull(); expect(state.finishTimeS).toBeNull();
    for (let i = 0; i < 59; i++) {
      qualifyInBay(state, short);
      expect(state.status).toBe('finale');
    }
    qualifyInBay(state, short);
    expect(state.status).toBe('cinematic');
    const skipped = structuredClone(state); completeFinale(skipped); expect(skipped.status).toBe('finished');
    const raceElapsedS = state.elapsedS;
    for (let i = 0; i < 240; i++) stepCampaign(state, .05, { ...telemetry(99.7, 0), calgaryArrival: arrival }, short);
    expect(state.status).toBe('finished'); expect(state.elapsedS).toBe(raceElapsedS); expect(state.finishTimeS).toBe(raceElapsedS);
  });
  it('resets boarding dwell when a wheel lifts or arrival telemetry is missing', () => {
    const short = { ...route, lengthM: 100, availableLengthM: 100, calgaryBoardingBay: bay };
    for (const kind of ['three-wheels', 'missing-arrival'] as const) {
      const state = createCampaign(options); enterFinale(state, short);
      for (let i = 0; i < 30; i++) qualifyInBay(state, short);
      const interrupted = kind === 'three-wheels'
        ? { ...telemetry(99.7, 0), calgaryArrival: { ...arrival, groundedWheels: 3 } }
        : telemetry(99.7, 0);
      stepCampaign(state, 1 / 120, interrupted, short);
      expect(state.status).toBe('finale');
      for (let i = 0; i < 59; i++) {
        qualifyInBay(state, short);
        expect(state.status).toBe('finale');
      }
      qualifyInBay(state, short);
      expect(state.status).toBe('cinematic');
    }
  });
  it('pause, paused ticks and resume restart boarding dwell from live physics', () => {
    const short = { ...route, lengthM: 100, availableLengthM: 100, calgaryBoardingBay: bay };
    const state = createCampaign(options); enterFinale(state, short);
    for (let i = 0; i < 30; i++) qualifyInBay(state, short);
    setPaused(state, true);
    for (let i = 0; i < 60; i++) stepCampaign(state, 1 / 120, { ...telemetry(99.7, 0), calgaryArrival: arrival }, short);
    expect(state.status).toBe('finale'); expect(state.paused).toBe(true);
    setPaused(state, false);
    for (let i = 0; i < 59; i++) {
      qualifyInBay(state, short);
      expect(state.status).toBe('finale');
    }
    qualifyInBay(state, short);
    expect(state.status).toBe('cinematic');
  });
  it('structured clones and restored checkpoints restart boarding dwell cleanly', () => {
    const short = { ...route, lengthM: 100, availableLengthM: 100, calgaryBoardingBay: bay };
    const state = createCampaign(options); enterFinale(state, short);
    for (let i = 0; i < 59; i++) qualifyInBay(state, short);
    expect(state.status).toBe('finale');
    const cloned = structuredClone(state);
    const restored = restoreCheckpoint(state, 0);
    for (const candidate of [cloned, restored]) {
      if (candidate.paused) setPaused(candidate, false);
      for (let i = 0; i < 59; i++) {
        qualifyInBay(candidate, short);
        expect(candidate.status).toBe('finale');
      }
      qualifyInBay(candidate, short);
      expect(candidate.status).toBe('cinematic');
    }
    expect(state.status).toBe('finale');
  });
  it('withholds finale without a boarding bay, continuous coverage, or campaign mode', () => {
    const complete = { ...route, lengthM: 100, availableLengthM: 100 };
    const withBay = { ...complete, calgaryBoardingBay: bay };
    const enter = (world: RouteMetadata) => {
      const state = createCampaign(options); state.progressM = 99.4; state.validatedProgressM = 99.4;
      stepCampaign(state, 1 / 120, { ...telemetry(99.7, 36), calgaryArrival: approachArrival }, world);
      return state;
    };
    for (const state of [enter(complete), enter({ ...withBay, progressIsContinuous: false })]) {
      expect(state.status).toBe('racing'); expect(state.checkpointEvents.filter(event => event.kind === 'finale')).toHaveLength(0);
      expect(state.finishRank).toBeNull(); expect(state.finishTimeS).toBeNull();
    }
    const freeDrive = createCampaign({ ...options, mode: 'free-drive' });
    freeDrive.progressM = 99.4; freeDrive.validatedProgressM = 99.4;
    stepCampaign(freeDrive, 1 / 120, { ...telemetry(99.7, 36), calgaryArrival: approachArrival }, withBay);
    expect(freeDrive.status).toBe('racing'); expect(freeDrive.checkpointEvents.filter(event => event.kind === 'finale')).toHaveLength(0);
  });
  it('restores a detached consistent checkpoint with retry accounting', () => {
    const state = createCampaign(options); drive(state, 1); const snapshot = structuredClone(state);
    stepCampaign(state, 1 / 120, { ...telemetry(state.progressM, 0), damage: 1, totalled: true }, route);
    expect(state.status).toBe('restart-required');
    const restored = restoreCheckpoint(snapshot, 1);
    expect(restored.elapsedS).toBe(snapshot.elapsedS); expect(restored.rivals).toEqual(snapshot.rivals);
    expect(restored.stats.retries).toBe(1); expect(restored.paused).toBe(true);
    restored.rivals[0]!.energy = 0; expect(snapshot.rivals[0]!.energy).toBeGreaterThan(0);
  });
  it('rejects mismatched datasets and malformed timing without silently running', () => {
    const state = createCampaign(options); drive(state, 1);
    expect(() => stepCampaign(state, 1 / 120, telemetry(), { ...route, hash: 'other' })).toThrow(/incompatible/);
    expect(() => stepCampaign(state, Infinity, telemetry(), route)).toThrow(/fixed step/);
    expect(() => stepCampaign(state, 1 / 120, telemetry(NaN), route)).toThrow(/finite/);
  });
  it('skip presentation preserves objectives and elapsed time', () => {
    const state = createCampaign(options); const objective = state.story.objective;
    skipStory(state); expect(state.story.visible).toBe(false); expect(state.story.objective).toBe(objective); expect(state.elapsedS).toBe(0);
  });
});
describe('persistent rivals and fair pursuit', () => {
  it('rival simulation is unchanged by player position, visibility or render schedule', () => {
    const first = createCampaign(options); const second = createCampaign(options);
    for (let i = 0; i < 1200; i++) {
      stepCampaign(first, 1 / 120, telemetry(first.progressM + .25, 30), route);
      stepCampaign(second, 1 / 120, telemetry(0, 0), route);
      if (i % 2 === 0) visibleRivals(first.rivals, first.progressM, 20);
      if (i % 4 === 0) visibleRivals(second.rivals, 900_000, 10);
    }
    expect(first.rivals).toEqual(second.rivals);
    expect(first.rivals[0]!.progressM).toBeGreaterThan(0);
    expect(first.rivals[0]!.vehicle.fuelUsedL).toBeGreaterThan(0);
    expect(migrateRival(first.rivals[0]!)).toEqual(first.rivals[0]);
  });
  it('does not integrate a physically advanced near rival twice while retaining history updates', () => {
    const state=createCampaign(options),near=state.rivals[0]!,far=state.rivals[1]!;
    near.status='racing';far.status='racing';near.progressM=10_000.2;near.vehicle.speedMps=20;near.vehicle.elapsedS=50;
    const physicsState=structuredClone(near.vehicle);
    stepCampaign(state,1/120,telemetry(),{...route,physicalRivalIds:new Set([near.id])});
    expect(near.vehicle).toEqual(physicsState);expect(near.elapsedS).toBeCloseTo(1/120);
    expect(near.checkpointM).toBe(10_000);expect(near.history.at(-1)?.kind).toBe('checkpoint');
    expect(far.vehicle.elapsedS).toBeGreaterThan(0);
  });
  it('a saved rival snapshot resumes deterministically with histories and energy', () => {
    const first = createCampaign(options); drive(first, 4);
    const restored = structuredClone(first); drive(first, 3); drive(restored, 3);
    expect(restored).toEqual(first);
  });
  it('rank uses authoritative progress and actual finish order, not car speed', () => {
    const state = createCampaign(options); state.progressM = state.validatedProgressM = 600;
    state.rivals[0]!.status = 'racing'; state.rivals[1]!.status = 'racing';
    state.rivals[0]!.progressM = 800; state.rivals[1]!.progressM = 400; state.rivals[1]!.speedMps = 200;
    expect(getStandings(state).slice(0, 2).map(r => r.id)).toEqual([state.rivals[0]!.id, 'player']);
    state.rivals[2]!.finishTimeS = 2; state.rivals[2]!.status = 'finished';
    expect(getStandings(state)[0]!.id).toBe(state.rivals[2]!.id);
  });
  it('difficulty changes fictional escalation, never another car property', () => {
    const low = createPursuit('relaxed'); const high = createPursuit('relentless');
    const incident = { ...telemetry(0, 50), collisionSeverity: .8 };
    stepPursuit(low, 1 / 120, 1, incident, true); stepPursuit(high, 1 / 120, 1, incident, true);
    expect(high.heat).toBeGreaterThan(low.heat); expect(high.requestedGroundUnits).toBeLessThanOrEqual(6);
    expect(incident.speedMps).toBe(50);
  });
  it('cannot catch a moving vehicle or a stopped vehicle without simulated units', () => {
    const pursuit = createPursuit('relentless'); pursuit.heat = 95;
    for (let i = 0; i < 1200; i++) stepPursuit(pursuit, 1 / 120, i / 120, { ...telemetry(0, 40), nearbyPursuers: 4 }, true);
    expect(pursuit.stage).not.toBe('caught');
    for (let i = 0; i < 1200; i++) stepPursuit(pursuit, 1 / 120, 10 + i / 120, telemetry(), true);
    expect(pursuit.stage).not.toBe('caught');
    for (let i = 0; i < 1000; i++) stepPursuit(pursuit, 1 / 120, 20 + i / 120, { ...telemetry(), nearbyPursuers: 1 }, true);
    expect(pursuit.stage).toBe('caught');
  });
  it('free drive has no rivals or pursuit pressure', () => {
    const state = createCampaign({ ...options, mode: 'free-drive' });
    stepCampaign(state, 1 / 120, { ...telemetry(), collisionSeverity: 1 }, route);
    expect(state.rivals).toHaveLength(0); expect(state.pursuit.heat).toBe(0); expect(state.pursuit.requestedGroundUnits).toBe(0);
  });
  it('director restores seed, avoids repeated event spam and rewards no collisions', () => {
    const director = createDirector(10); const weather = createWeather(10, 'summer', 'rain');
    const state = createCampaign(options);
    stepDirector(director, 1 / 120, 21, telemetry(100, 25), 0, state.rivals, weather, 100_000);
    const first = structuredClone(director); expect(first.active).not.toBeNull();
    const fork = structuredClone(director);
    stepDirector(director, 1 / 120, 22, telemetry(101, 25), 1, state.rivals, weather, 100_000);
    stepDirector(fork, 1 / 120, 22, telemetry(101, 25), 1, state.rivals, weather, 100_000);
    expect(director).toEqual(fork); expect(director.history[0]!.failed).toBe(true); expect(director.active).toBeNull();
    expect(director.nextEventS).toBeGreaterThan(22);
  });
});
function frame(timeS: number): ReplayFrame {
  return { timeS, worldUtcMs: Date.UTC(2026, 0, 1) + timeS * 1000, progressM: timeS * 10, weather: createWeather(2, 'summer'), events: [], vehicles: [{ id: 'player', carId, x: timeS, y: 0, z: timeS * 10, heading: 0, speedMps: 10, steer: 0, wheelAngle: 0, damage: 0 }] };
}
describe('bounded replay independent of authoritative race', () => {
  it('records detached snapshots and drops the oldest frames at its fixed capacity', () => {
    const recorder = new ReplayRecorder('test', 'hash', 10, 12);
    const source = frame(0); recorder.record(source); source.vehicles[0]!.x = 999;
    expect(recorder.snapshot().frames[0]!.vehicles[0]!.x).toBe(0);
    for (let i = 1; i < 30; i++) recorder.record(frame(i * .1));
    const data = recorder.snapshot(); expect(data.frames).toHaveLength(12); expect(data.frames[0]!.timeS).toBeCloseTo(1.8);
    expect(importReplay(recorder.export(), 'test', 'hash')).toEqual(data);
  });
  it('bounds recorded bytes as well as frame count in dense event scenes', () => {
    const recorder = new ReplayRecorder('test', 'hash');
    for (let i = 0; i < 240; i++) {
      const dense = frame(i); dense.events = Array.from({ length: 40 }, () => 'x'.repeat(990)); recorder.record(dense);
    }
    expect(recorder.snapshot().frames.length).toBeLessThan(240);
    expect(new TextEncoder().encode(recorder.export()).byteLength).toBeLessThanOrEqual(8 * 1024 * 1024);
    recorder.clear(); recorder.record(frame(0)); expect(recorder.snapshot().frames).toHaveLength(1);
  });
  it('scrubs with short-arc rotation and never mutates stored scenes', () => {
    const recorder = new ReplayRecorder('test', 'hash'); const a = frame(0); const b = frame(1);
    a.vehicles[0]!.heading = Math.PI * 179 / 180; b.vehicles[0]!.heading = -Math.PI * 179 / 180;
    recorder.record(a); recorder.record(b); const data = recorder.snapshot(); const original = structuredClone(data);
    const mid = sampleReplay(data, .5)!; expect(mid.vehicles[0]!.x).toBeCloseTo(.5); expect(Math.abs(mid.vehicles[0]!.heading)).toBeCloseTo(Math.PI);
    mid.vehicles[0]!.damage = 1; expect(data).toEqual(original);
  });
  it('retains recorded 3D rotation, paint and fast wheel/suspension motion', () => {
    const recorder=new ReplayRecorder('test','hash'),a=frame(0),b=frame(1);
    a.vehicles[0]!.rotation={x:0,y:0,z:0,w:1};b.vehicles[0]!.rotation={x:0,y:Math.sin(.6),z:0,w:Math.cos(.6)};
    a.vehicles[0]!.paint='#112233';b.vehicles[0]!.paint='#112233';
    a.vehicles[0]!.wheels={frontLeft:{angleRad:0,compressionM:.08,angularSpeedRad:80}};
    b.vehicles[0]!.wheels={frontLeft:{angleRad:80%(Math.PI*2),compressionM:.12,angularSpeedRad:80}};
    recorder.record(a);recorder.record(b);const mid=sampleReplay(recorder.snapshot(),.5)!.vehicles[0]!;
    expect(mid.rotation?.y).toBeCloseTo(Math.sin(.3));expect(mid.rotation?.w).toBeCloseTo(Math.cos(.3));expect(mid.paint).toBe('#112233');
    expect(mid.wheels?.frontLeft?.angleRad).toBeCloseTo(40);expect(mid.wheels?.frontLeft?.compressionM).toBeCloseTo(.1);
  });
  it('rejects version, dataset, duplicate time and nonfinite records', () => {
    const recorder = new ReplayRecorder('test', 'hash'); recorder.record(frame(1));
    expect(() => recorder.record(frame(.5))).toThrow(/monotonic/);
    expect(() => recorder.record(frame(NaN))).toThrow();
    expect(() => importReplay(recorder.export(), 'wrong', 'hash')).toThrow(/different world/);
    const data = JSON.parse(recorder.export()); data.version = 2;
    expect(() => importReplay(JSON.stringify(data), 'test', 'hash')).toThrow(/version/);
    data.version = 1; data.frames[0].weather = {};
    expect(() => importReplay(JSON.stringify(data), 'test', 'hash')).toThrow(/weather/);
  });
  it('stops playback cleanly at the end without stepping campaign state', () => {
    const recorder = new ReplayRecorder('test', 'hash'); recorder.record(frame(0)); recorder.record(frame(1));
    const playback = { timeS: .9, playing: true, camera: 'chase' as const, speed: 1 };
    stepPlayback(playback, recorder.snapshot(), .2); expect(playback.timeS).toBe(1); expect(playback.playing).toBe(false);
  });
});

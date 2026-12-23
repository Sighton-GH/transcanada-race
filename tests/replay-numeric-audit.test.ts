import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { WeatherVisual } from '../src/render/weather';
import { solarDirection } from '../src/render/solar';
import { briefRecord, captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import { createVehicleState } from '../src/vehicles/state';
import { getVehicleDefinition, NPC_VEHICLES, VEHICLES } from '../src/vehicles/definitions';
import { createWeather } from '../src/race/weather';
import { importReplay, ReplayRecorder, sampleReplay, stepPlayback, type ReplayData } from '../src/race/replay';
import { decodeReplayFile, encodeReplayFile } from '../src/race/replay-file';

function fixture(): ReplayData {
  const live = createVehicleState('aurora-e', { x: 20, y: 2, z: 50 });
  const first = {
    timeS: 1000, worldUtcMs: Date.UTC(2026, 0, 1) + 1_000_000, progressM: 10,
    season: 'summer' as const, weather: createWeather(7, 'summer', 'rain'), events: [],
    vehicles: [{ id: 'player', carId: live.definitionId, x: 20, y: 2, z: 50, heading: .1,
      speedMps: 10, steer: .1, wheelAngle: 1, damage: 0,
      presentation: captureVehiclePresentation(live),
      wheels: { frontLeft: { angleRad: 1, compressionM: .08, angularSpeedRad: 10 } } }],
    aircraft: [{ id: 'audit-aircraft', position: { x: 80, y: 100, z: 80 }, velocity: { x: 0, y: 0, z: 10 },
      heading: .1, bankRad: .1, rotorAngleRad: 1, rotorSpeedRadS: 36,
      phase: 'tracking' as const, searchlight: true, lineOfSight: true }],
  };
  const last = structuredClone(first); last.timeS += 1; last.worldUtcMs += 1000; last.progressM += 10;
  last.vehicles[0]!.z += 10; last.vehicles[0]!.heading = .2; last.vehicles[0]!.wheelAngle = 11;
  last.vehicles[0]!.wheels.frontLeft.angleRad = 11 % (2 * Math.PI);
  last.aircraft[0]!.position.z += 10; last.aircraft[0]!.rotorAngleRad = 37 % (2 * Math.PI);
  return { version: 1, datasetId: 'numeric-audit', routeHash: 'numeric-audit-hash', capacity: 20, sampleHz: 10, frames: [first, last] };
}

/** Independent writer deliberately does not use production validation. A valid
 * gzip checksum identifies bytes; it does not establish safe scene semantics. */
function containerFor(text: string): Uint8Array<ArrayBuffer> {
  const raw = Buffer.from(text), payload = gzipSync(raw), file = new Uint8Array(48 + payload.length), header = new DataView(file.buffer);
  file.set([84, 67, 82, 82]); header.setUint16(4, 1); header.setUint16(6, 1);
  header.setUint32(8, raw.length); header.setUint32(12, payload.length);
  file.set(createHash('sha256').update(raw).digest(), 16); file.set(payload, 48); return file;
}
function nonFinitePaths(value: unknown, path = ''): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [`${path}=${String(value)}`];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => nonFinitePaths(child, `${path}.${key}`));
  return [];
}
function inspectAccepted(data: ReplayData): Record<string, unknown> {
  const first = data.frames[0]!, last = data.frames.at(-1)!;
  const sample = sampleReplay(data, first.timeS * .5 + last.timeS * .5)!;
  const result: Record<string, unknown> = { sampledNonFinitePaths: nonFinitePaths(sample), calendarDateValid: Number.isFinite(new Date(sample.worldUtcMs).getTime()) };
  try { result.solarNonFinitePaths = nonFinitePaths(solarDirection(sample.worldUtcMs, 49.38, -123.27)); }
  catch (error) { result.solarError = (error as Error).message; }
  try { result.presentationNonFinitePaths = nonFinitePaths(replayVehicleState(sample.vehicles[0]!)); }
  catch (error) { result.presentationError = (error as Error).message; }
  // Executes the production particle generator and reads its actual vertex
  // buffer. NullEngine is a geometry proxy, not browser/GPU visual evidence.
  const engine = new NullEngine(), scene = new Scene(engine), weather = new WeatherVisual(scene);
  try {
    weather.update(sample.weather, sample.timeS, Vector3.Zero());
    const positions = scene.getMeshByName('local-weather')!.getVerticesData('position')!;
    result.weatherVertexCount = positions.length / 3;
    result.nonFiniteWeatherCoordinates = Array.from(positions).filter(value => !Number.isFinite(value)).length;
  } finally { weather.dispose(); scene.dispose(); engine.dispose(); }
  return result;
}

type Attack = { name: string; mutate(data: ReplayData): void; error: RegExp };
const bothVehicles = (data: ReplayData, key: 'heading' | 'steer' | 'wheelAngle') => {
  data.frames[0]!.vehicles[0]![key] = 1e308; data.frames[1]!.vehicles[0]![key] = -1e308;
};
const attacks: Attack[] = [
  { name: 'vehicle-heading-overflow', mutate: data => bothVehicles(data, 'heading'), error: /replay.*heading/i },
  { name: 'steering-overflow', mutate: data => bothVehicles(data, 'steer'), error: /replay.*steer/i },
  { name: 'legacy-wheel-angle-overflow', mutate: data => bothVehicles(data, 'wheelAngle'), error: /replay.*wheel/i },
  { name: 'calendar-interpolation-overflow', mutate: data => { data.frames[0]!.worldUtcMs = -1e308; data.frames[1]!.worldUtcMs = 1e308; }, error: /replay.*UTC/i },
  { name: 'elapsed-time-overflow', mutate: data => { data.frames[1]!.timeS = 1e308; }, error: /replay.*time/i },
  { name: 'route-progress-overflow', mutate: data => { data.frames[0]!.progressM = 1e308; data.frames[1]!.progressM = -1e308; }, error: /replay.*progress/i },
  { name: 'wheel-angle-overflow', mutate: data => { data.frames[0]!.vehicles[0]!.wheels!.frontLeft!.angleRad = 1e308; data.frames[1]!.vehicles[0]!.wheels!.frontLeft!.angleRad = -1e308; }, error: /replay.*wheel/i },
  { name: 'wheel-turn-overflow', mutate: data => { for (const frame of data.frames) frame.vehicles[0]!.wheels!.frontLeft!.angularSpeedRad = 1e308; }, error: /replay.*wheel/i },
  { name: 'wind-particle-overflow', mutate: data => { for (const frame of data.frames) frame.weather.windMps = 1e308; }, error: /replay.*wind/i },
  { name: 'negative-wind-speed', mutate: data => { data.frames[0]!.weather.windMps = -1; }, error: /replay.*wind/i },
  { name: 'ambient-temperature-overflow', mutate: data => { data.frames[0]!.weather.temperatureC = 1e308; }, error: /replay.*temperature/i },
  { name: 'weather-deadline-overflow', mutate: data => { data.frames[0]!.weather.nextChangeS = 1e308; }, error: /replay.*weather.*time/i },
  { name: 'weather-seed-overflow', mutate: data => { data.frames[0]!.weather.rng = 1e308; }, error: /replay.*seed/i },
  { name: 'fractional-weather-seed', mutate: data => { data.frames[0]!.weather.rng = 1.5; }, error: /replay.*seed/i },
  { name: 'aircraft-heading-overflow', mutate: data => { data.frames[0]!.aircraft![0]!.heading = 1e308; data.frames[1]!.aircraft![0]!.heading = -1e308; }, error: /replay.*aircraft.*heading/i },
  { name: 'aircraft-rotor-angle-overflow', mutate: data => { data.frames[0]!.aircraft![0]!.rotorAngleRad = 1e308; data.frames[1]!.aircraft![0]!.rotorAngleRad = -1e308; }, error: /replay.*rotor/i },
  { name: 'service-phase-time-overflow', mutate: data => { data.frames[0]!.vehicles[0]!.presentation!.service.phaseTimeS = 1e308; }, error: /replay.*service.*time/i },
  { name: 'service-cooldown-overflow', mutate: data => { data.frames[0]!.vehicles[0]!.presentation!.service.cooldownS = 1e308; }, error: /replay.*service.*time/i },
  { name: 'service-delivered-fuel-overflow', mutate: data => { data.frames[0]!.vehicles[0]!.presentation!.service.deliveredL = 1e308; }, error: /replay.*service.*resource/i },
  { name: 'service-delivered-energy-overflow', mutate: data => { data.frames[0]!.vehicles[0]!.presentation!.service.deliveredKwh = 1e308; }, error: /replay.*service.*resource/i },
  { name: 'unknown-rendered-car', mutate: data => { for (const frame of data.frames) frame.vehicles[0]!.carId = 'unavailable-model'; }, error: /replay.*model/i },
  { name: 'changed-car-identity', mutate: data => { data.frames[1]!.vehicles[0]!.carId = 'vesper-e'; }, error: /replay.*identity/i },
];

const observations: Record<string, unknown>[] = [];
afterAll(() => {
  const report = process.env.TCR_REPLAY_AUDIT_REPORT;
  if (report) {
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, JSON.stringify({ schemaVersion: 1, purpose: 'Independent adversarial replay numeric audit', runtime: process.version,
      baselineCommit: '7264482ddae647bf45b125981513420e7f1e301a',
      sourceSha256: createHash('sha256').update(readFileSync('src/race/replay.ts')).digest('hex'),
      testSha256: createHash('sha256').update(readFileSync('tests/replay-numeric-audit.test.ts')).digest('hex'),
      visualEvidenceLimit: 'Production WeatherVisual geometry under Babylon NullEngine; no browser rasterization or hardware performance claim.',
      observations }, null, 2) + '\n');
  }
});

describe('independent hostile replay semantics', () => {
  it.each(attacks)('rejects $name at JSON and checksum-valid gzip ingress without rewriting it', async ({ name, mutate, error }) => {
    const data = fixture(); mutate(data); const text = JSON.stringify(data), bytes = containerFor(text);
    const observation: Record<string, unknown> = { name, jsonBytes: Buffer.byteLength(text), compressedBytes: bytes.byteLength,
      inputSha256: createHash('sha256').update(text).digest('hex'), containerSha256: createHash('sha256').update(bytes).digest('hex') };
    if (process.env.TCR_REPLAY_AUDIT_CAPTURE_INPUTS === '1') {
      const folder = 'evidence/replay-numeric/negative-inputs'; mkdirSync(folder, { recursive: true });
      writeFileSync(`${folder}/${name}.json`, text + '\n'); writeFileSync(`${folder}/${name}.tcrreplay`, bytes);
    }
    let imported: ReplayData | undefined;
    try { imported = importReplay(text, data.datasetId, data.routeHash); observation.jsonAccepted = true; }
    catch (failure) { observation.jsonError = (failure as Error).message; }
    if (imported) observation.acceptedScene = inspectAccepted(imported);
    try { await decodeReplayFile(bytes, data.datasetId, data.routeHash); observation.gzipAccepted = true; }
    catch (failure) { observation.gzipError = (failure as Error).message; }
    try { await encodeReplayFile(data); observation.encoderAccepted = true; }
    catch (failure) { observation.encoderError = (failure as Error).message; }
    observations.push(observation);
    expect(observation.jsonError, name).toMatch(error);
    expect(observation.gzipError, name).toMatch(error);
    expect(observation.encoderError, name).toMatch(error);
    expect(JSON.stringify(data)).toBe(text);
  });
});

describe('legitimate recorded scene retention', () => {
  it('imports the complete 1800-frame sixteen-racer ring produced by the actual recorder', () => {
    const source = fixture().frames[0]!;
    delete source.aircraft;
    const model = source.vehicles[0]!; delete model.presentation; delete model.wheels;
    source.vehicles = Array.from({ length: 16 }, (_, index) => ({ ...model, id: index ? `rival-${index}` : 'player', x: index * 5 }));
    const recorder = new ReplayRecorder('numeric-audit', 'numeric-audit-hash');
    for (let index = 0; index < 1800; index++) {
      source.timeS = index / 10; source.worldUtcMs = Date.UTC(2026, 0, 1) + index * 100;
      expect(recorder.record(source)).toBe(true);
    }
    const text = recorder.export();
    const observation: Record<string, unknown> = { name: 'legitimate1800-frame-sixteen-racer-ring', frames: recorder.snapshot().frames.length, bytes: Buffer.byteLength(text) };
    observations.push(observation);
    let replay: ReplayData;
    try { replay = importReplay(text, 'numeric-audit', 'numeric-audit-hash'); }
    catch (error) { observation.importError = (error as Error).message; throw error; }
    expect(replay.frames).toHaveLength(1800); expect(replay.frames.every(frame => frame.vehicles.length === 16)).toBe(true);
    expect(replay).toEqual(recorder.snapshot()); observation.importedFrames = replay.frames.length;
  });

  it('opens the retained actual Chromium export byte-for-byte without migrating the recording', async () => {
    const bytes = readFileSync('evidence/ci-2f320d4/08-exported-replay.tcrreplay');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('77af7eb5016bc49ed0914ea965abf4cf85c8478338c21899efb9b122ce0bbfc6');
    const expected = JSON.parse(gunzipSync(bytes.subarray(48)).toString('utf8')) as ReplayData;
    expect(expected.frames).toHaveLength(52);
    const imported = await decodeReplayFile(bytes, expected.datasetId, expected.routeHash);
    expect(imported).toEqual(expected);
    for (const frame of imported.frames) expect(nonFinitePaths(sampleReplay(imported, frame.timeS))).toEqual([]);
    observations.push({ name: 'actual-chromium-2f320d4-export', bytes: bytes.length, frames: imported.frames.length, exactPreservation: true });
  });

  it.each([...VEHICLES, ...NPC_VEHICLES])('preserves supported model $id and legacy optional-field absence', ({ id }) => {
    const data = fixture();
    for (const frame of data.frames) {
      frame.vehicles[0]!.carId = id;
      delete frame.vehicles[0]!.presentation; delete frame.vehicles[0]!.wheels; delete frame.aircraft; delete frame.season;
    }
    const imported = importReplay(JSON.stringify(data), data.datasetId, data.routeHash);
    expect(imported).toEqual(data);
    const state = replayVehicleState(sampleReplay(imported, 1000.5)!.vehicles[0]!);
    expect(state.definitionId).toBe(id); expect(nonFinitePaths(state)).toEqual([]);
  });

  it('retains a valid recording after a rejected identity change and releases identities with evicted frames or clear', () => {
    const recorder = new ReplayRecorder('numeric-audit', 'numeric-audit-hash', 10, 2);
    const [first, next] = fixture().frames;
    recorder.record(first!); const before = recorder.snapshot(); next!.vehicles[0]!.carId = 'vesper-e';
    expect(() => recorder.record(next!)).toThrow(/identity.*model/i); expect(recorder.snapshot()).toEqual(before);
    const absent = structuredClone(first!); absent.vehicles = []; delete absent.aircraft;
    absent.timeS += 1; recorder.record(absent); absent.timeS += 1; recorder.record(absent);
    next!.timeS = absent.timeS + 1; expect(recorder.record(next!)).toBe(true);
    expect(importReplay(recorder.export(), 'numeric-audit', 'numeric-audit-hash')).toEqual(recorder.snapshot());
    recorder.clear(); first!.vehicles[0]!.carId = 'atlas-v16'; expect(recorder.record(first!)).toBe(true);
  });

  it('retains full-turn wheel motion and shortest-arc headings on a valid unwrapped legacy recording', () => {
    const data = fixture();
    data.frames[0]!.vehicles[0]!.heading = 1000 * Math.PI * 2 + 179 * Math.PI / 180;
    data.frames[1]!.vehicles[0]!.heading = -1000 * Math.PI * 2 - 179 * Math.PI / 180;
    const imported = importReplay(JSON.stringify(data), data.datasetId, data.routeHash), mid = sampleReplay(imported, 1000.5)!;
    expect(Math.cos(mid.vehicles[0]!.heading)).toBeCloseTo(-1, 10);
    expect(mid.vehicles[0]!.wheels!.frontLeft!.angleRad).toBeCloseTo(6, 10);
    expect(imported).toEqual(data);
  });
});

describe('bounded replay arithmetic and retained structure protection', () => {
  it('samples the documented largest domains with finite actual vehicle, solar and weather geometry', async () => {
    const data = fixture();
    for (let i = 0; i < data.frames.length; i++) {
      const frame = data.frames[i]!, direction = i ? 1 : -1;
      frame.timeS = i * 2 ** 32; frame.worldUtcMs = direction * 8_640_000_000_000_000;
      frame.progressM = i * 50_000_000; frame.weather.windMps = 150;
      frame.weather.temperatureC = direction * 100; frame.weather.nextChangeS = 2 ** 32 + 900; frame.weather.rng = 0xffffffff;
      const vehicle = frame.vehicles[0]!; vehicle.heading = direction * 2 ** 32; vehicle.wheelAngle = direction * 2 ** 32;
      vehicle.x = direction * 50_000_000; vehicle.y = -direction * 50_000_000; vehicle.z = direction * 50_000_000;
      vehicle.steer = direction * Math.PI / 2; vehicle.speedMps = direction * 300;
      vehicle.wheels!.frontLeft!.angleRad = direction * 2 ** 32; vehicle.wheels!.frontLeft!.angularSpeedRad = 2000;
      vehicle.presentation!.service.phaseTimeS = 2 ** 32; vehicle.presentation!.service.cooldownS = 2 ** 32;
      vehicle.presentation!.service.deliveredL = 2000; vehicle.presentation!.service.deliveredKwh = 2000;
      frame.aircraft![0]!.heading = direction * 2 ** 32; frame.aircraft![0]!.rotorAngleRad = direction * 2 ** 32;
    }
    const imported = await decodeReplayFile(await encodeReplayFile(data), data.datasetId, data.routeHash);
    expect(imported).toEqual(data);
    for (const fraction of [0, .01, .25, .5, .99, 1]) {
      const sample = sampleReplay(imported, fraction * 2 ** 32)!;
      expect(nonFinitePaths(sample)).toEqual([]); expect(Number.isFinite(new Date(sample.worldUtcMs).getTime())).toBe(true);
    }
    const geometry = inspectAccepted(imported);
    expect(geometry).toMatchObject({ sampledNonFinitePaths: [], solarNonFinitePaths: [], presentationNonFinitePaths: [], nonFiniteWeatherCoordinates: 0, calendarDateValid: true });
    observations.push({ name: 'largest-supported-domains', geometry });
  });

  it.each([
    ['time', (data: ReplayData) => { data.frames[1]!.timeS = 2 ** 32 + 1; }],
    ['UTC', (data: ReplayData) => { data.frames[0]!.worldUtcMs = 8_640_000_000_000_001; }],
    ['progress', (data: ReplayData) => { data.frames[0]!.progressM = 50_000_001; }],
    ['heading', (data: ReplayData) => { data.frames[0]!.vehicles[0]!.heading = 2 ** 32 + 1; }],
    ['steer', (data: ReplayData) => { data.frames[0]!.vehicles[0]!.steer = Math.PI / 2 + .001; }],
    ['wheel', (data: ReplayData) => { data.frames[0]!.vehicles[0]!.wheels!.frontLeft!.angularSpeedRad = 2000.001; }],
    ['wind', (data: ReplayData) => { data.frames[0]!.weather.windMps = 150.001; }],
    ['temperature', (data: ReplayData) => { data.frames[0]!.weather.temperatureC = -100.001; }],
    ['seed', (data: ReplayData) => { data.frames[0]!.weather.rng = 0x100000000; }],
    ['service time', (data: ReplayData) => { data.frames[0]!.vehicles[0]!.presentation!.service.phaseTimeS = 2 ** 32 + 1; }],
    ['service resource', (data: ReplayData) => { data.frames[0]!.vehicles[0]!.presentation!.service.deliveredL = 2000.001; }],
  ] as const)('rejects just beyond the supported %s domain', (field, mutate) => {
    const data = fixture(); mutate(data);
    expect(() => importReplay(JSON.stringify(data), data.datasetId, data.routeHash)).toThrow(new RegExp(`replay.*${field}`, 'i'));
  });

  it.each(['rotation', 'wheels', 'sound', 'presentation'] as const)('rejects explicit null %s without treating it as absent legacy data', field => {
    const data = fixture(); Reflect.set(data.frames[0]!.vehicles[0]!, field, null);
    expect(() => importReplay(JSON.stringify(data), data.datasetId, data.routeHash)).toThrow(/replay/i);
  });

  it.each(['vehicle-budget', 'aircraft-budget', 'event-budget', 'frame-budget', 'bytes', 'depth', 'forbidden-envelope', 'forbidden-frame'] as const)('retains %s protection after the full-ring repair', kind => {
    const data = fixture(), frame = data.frames[0]!;
    if (kind === 'vehicle-budget') frame.vehicles = Array.from({ length: 129 }, (_, i) => ({ ...frame.vehicles[0]!, id: `car-${i}` }));
    if (kind === 'aircraft-budget') frame.aircraft = Array.from({ length: 5 }, (_, i) => ({ ...frame.aircraft![0]!, id: `air-${i}` }));
    if (kind === 'event-budget') frame.events = Array.from({ length: 65 }, () => 'event');
    if (kind === 'frame-budget') data.frames = Array.from({ length: 1801 }, () => frame);
    if (kind === 'bytes') Reflect.set(data, 'extra', 'x'.repeat(8 * 1024 * 1024));
    if (kind === 'depth') { let nested: unknown = 1; for (let i = 0; i < 49; i++) nested = { next: nested }; Reflect.set(frame, 'extra', nested); }
    if (kind === 'forbidden-envelope') Reflect.set(data, 'extra', JSON.parse('{"constructor":1}'));
    if (kind === 'forbidden-frame') Reflect.set(frame, 'extra', JSON.parse('{"__proto__":1}'));
    expect(() => importReplay(JSON.stringify(data), data.datasetId, data.routeHash)).toThrow(/replay|structure|forbidden/i);
  });

  it('rejects cross-frame reuse of a vehicle identity by an aircraft', () => {
    const data = fixture(); data.frames[1]!.vehicles = []; data.frames[1]!.aircraft![0]!.id = 'player';
    expect(() => importReplay(JSON.stringify(data), data.datasetId, data.routeHash)).toThrow(/identity.*model/i);
  });

  it('rejects a nonfinite playback cursor before mutating playback', () => {
    const playback = { timeS: NaN, playing: true, speed: 1, camera: 'chase' as const };
    expect(() => stepPlayback(playback, fixture(), .1)).toThrow(/cursor/); expect(Number.isNaN(playback.timeS)).toBe(true);
  });
  it('records ordinary traffic briefly, brake lights included, and keeps the paint', () => {
    const state = createVehicleState('traffic-sedan'), pose = { id: 'traffic-1' } as never; expect(briefRecord(pose, state).hurt).toBeUndefined();
    state.damage.body = .2; state.damage.wheels.frontLeft = .1; const hurt = briefRecord(pose, state).hurt!; expect(hurt).toEqual(state.damage); expect(hurt).not.toBe(state.damage);
    const data = fixture(), recorder = new ReplayRecorder(data.datasetId, data.routeHash, data.sampleHz, data.capacity);
    const car = { id: 'traffic-1', carId: 'traffic-sedan', actorKind: 'civilian' as const, model: 'sedan' as const, x: -229151.20434570312, y: 5.123456789, z: 1, heading: .123456789, speedMps: 29.4591143802065, steer: 0, wheelAngle: 1, damage: 0, paint: '#806f63', braking: true };
    recorder.record({ ...data.frames[0]!, vehicles: [...data.frames[0]!.vehicles, car as never] });
    const text = recorder.export(), back = importReplay(text, data.datasetId, data.routeHash).frames[0]!, seen = back.vehicles.find(v => v.id === 'traffic-1')!;
    expect(back.timeS).toBe(data.frames[0]!.timeS); expect(seen.x).toBeCloseTo(car.x, 3); expect(text).not.toContain('29.4591143');
    const drawn = replayVehicleState(seen); expect(drawn.cosmetics.paint).toBe('#806f63'); expect(drawn.accelerationMps2).toBeLessThan(-.8);
    // Its wheels roll on by its speed between two frames, the short way round only if that is how far they went.
    const definition = getVehicleDefinition('traffic-sedan'), turn = 29.4591 * .1 / definition.wheelRadiusM, brief = briefRecord({ ...car, wheels: fixture().frames[0]!.vehicles[0]!.wheels } as never, createVehicleState('traffic-sedan')); expect(brief.wheels).toBeUndefined(); expect(brief.braking).toBe(false);
    const pair = { ...data, frames: [{ ...data.frames[0]!, vehicles: [car as never] }, { ...data.frames[0]!, timeS: data.frames[0]!.timeS + .1, vehicles: [{ ...car, wheelAngle: (1 + turn) % (2 * Math.PI) } as never] }] };
    expect(sampleReplay(pair, pair.frames[0]!.timeS + .05)!.vehicles[0]!.wheelAngle).toBeCloseTo(1 + turn / 2, 3);
    const wreck = { ...car, damage: hurt.body, hurt } as never, crashed = { ...data, frames: [{ ...data.frames[0]!, vehicles: [wreck] }] }, loaded = importReplay(JSON.stringify(crashed), data.datasetId, data.routeHash).frames[0]!.vehicles[0]!;
    expect(replayVehicleState(loaded).damage).toEqual(state.damage); expect(() => importReplay(JSON.stringify(crashed).replace('"frontLeft":0.1', '"frontLeft":7'), data.datasetId, data.routeHash)).toThrow(/component damage/);
    expect(() => importReplay(text.replace('"braking":true', '"braking":"yes"'), data.datasetId, data.routeHash)).toThrow(/brake lights/);
  });
});

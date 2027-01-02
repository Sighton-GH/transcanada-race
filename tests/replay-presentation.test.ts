import { describe, expect, it } from 'vitest';
import { createVehicleState } from '../src/vehicles/state';
import { VEHICLES } from '../src/vehicles/definitions';
import { createCampaign } from '../src/race/campaign';
import { importReplay, sampleReplay, ReplayRecorder, type ReplayData, type ReplayFrame, type ReplayVehicle } from '../src/race/replay';
import { panelWarning } from '../src/render/instrument-panel';
import { captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';

function fixture() {
  const vehicle = createVehicleState(VEHICLES[0]!, { x: 10, y: 4, z: 30 });
  vehicle.cosmetics = { paint: '#326699', metallic: .7, wheelColor: '#555555', stripe: true };
  vehicle.damage.body = .2; vehicle.damage.wheels.frontLeft = .4; vehicle.accelerationMps2 = -2;
  vehicle.service = { phase: 'transferring', mode: 'mobile', resource: 'electric', phaseTimeS: 2, deliveredL: 0, deliveredKwh: 1, cooldownS: 0, reason: '' };
  vehicle.engineRpm = 3100; vehicle.gear = 2; vehicle.batteryKwh = 60; vehicle.nitro = 40;
  const record: ReplayVehicle = { id: 'player', carId: vehicle.definitionId, x: 10, y: 4, z: 30, heading: .5, speedMps: 12, steer: .1, wheelAngle: 2, damage: .2,
    paint: vehicle.cosmetics.paint, presentation: captureVehiclePresentation(vehicle), sound: { rpm: 3100, gear: 2, load: .5, slip: .01, turbo: .2, nitro: false } };
  const campaign = createCampaign({ carId: vehicle.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 44 });
  const first: ReplayFrame = { timeS: 0, worldUtcMs: campaign.worldUtcMs, progressM: 10, vehicles: [record], weather: campaign.weather, events: [], season: 'winter' };
  const last = structuredClone(first); last.timeS = 2; last.worldUtcMs += 2000; last.progressM = 40;
  last.vehicles[0]!.presentation!.batteryKwh = 40; last.vehicles[0]!.presentation!.nitro = 20; last.vehicles[0]!.presentation!.service.phaseTimeS = 4;
  const data: ReplayData = { version: 1, datasetId: 'fixture', routeHash: 'fixturehash', capacity: 20, sampleHz: 10, frames: [first, last] };
  return { vehicle, record, data };
}
describe('detached recorded vehicle presentation', () => {
  it('captures finish, damage, service, instruments and resources without sharing live state', () => {
    const f = fixture(); f.vehicle.cosmetics.paint = '#eeeeee'; f.vehicle.damage.wheels.frontLeft = 0; f.vehicle.service.phase = 'idle';
    const rendered = replayVehicleState(f.record);
    expect(rendered).toMatchObject({ position: { x: 10, y: 4, z: 30 }, engineRpm: 3100, gear: 2, batteryKwh: 60, accelerationMps2: -2,
      cosmetics: { paint: '#326699', metallic: .7, wheelColor: '#555555', stripe: true }, damage: { body: .2, wheels: { frontLeft: .4 } }, service: { phase: 'transferring' } });
    rendered.cosmetics.paint = '#ffffff'; rendered.damage.wheels.frontLeft = 1; rendered.service.phaseTimeS = 99;
    expect(f.record.presentation!.cosmetics.paint).toBe('#326699'); expect(f.record.presentation!.damage.wheels.frontLeft).toBe(.4); expect(f.record.presentation!.service.phaseTimeS).toBe(2);
  });
  it('interpolates continuous readouts but keeps discrete phases and recorded finish', () => {
    const f = fixture(), restored = importReplay(JSON.stringify(f.data), 'fixture', 'fixturehash');
    const sample = sampleReplay(restored, 1)!; expect(sample.season).toBe('winter');
    expect(sample.vehicles[0]!.presentation).toMatchObject({ batteryKwh: 50, nitro: 30, service: { phaseTimeS: 3 }, cosmetics: { paint: '#326699' } });
    restored.frames[1]!.vehicles[0]!.presentation!.service.phase = 'complete';
    expect(sampleReplay(restored, 1)!.vehicles[0]!.presentation!.service).toMatchObject({ phase: 'transferring', phaseTimeS: 2 });
  });
  it('plays legacy v1 frames using deterministic defaults without requiring live state', () => {
    const f = fixture(); for (const frame of f.data.frames) { delete frame.vehicles[0]!.presentation; delete frame.season; }
    const legacy = importReplay(JSON.stringify(f.data), 'fixture', 'fixturehash'); const visual = replayVehicleState(sampleReplay(legacy, 1)!.vehicles[0]!);
    expect(visual.service.phase).toBe('idle'); expect(visual.cosmetics.paint).toBe('#326699'); expect(visual.damage.body).toBe(.2); expect(visual.engineRpm).toBe(3100);
  });
  it.each(['metallic', 'wheel-colour', 'conflicting-paint', 'conflicting-damage', 'wheel-damage', 'negative-fuel', 'service-phase'] as const)('rejects invalid %s from an imported replay', kind => {
    const f = fixture(), p = f.data.frames[0]!.vehicles[0]!.presentation!;
    if (kind === 'metallic') p.cosmetics.metallic = 2;
    if (kind === 'wheel-colour') p.cosmetics.wheelColor = 'red';
    if (kind === 'conflicting-paint') p.cosmetics.paint = '#abcdef';
    if (kind === 'conflicting-damage') p.damage.body = .8;
    if (kind === 'wheel-damage') p.damage.wheels.rearRight = -.1;
    if (kind === 'negative-fuel') p.fuelL = -1;
    if (kind === 'service-phase') Object.assign(p.service, { phase: 'teleported' });
    expect(() => importReplay(JSON.stringify(f.data), 'fixture', 'fixturehash')).toThrow(/replay/i);
  });
  it('does not let additional presentation fields override the validated pose or model', () => {
    const f = fixture(); Object.assign(f.record.presentation!, { position: { x: 1e50, y: 1e50, z: 1e50 }, definitionId: 'untrusted' });
    const rendered = replayVehicleState(f.record); expect(rendered.definitionId).toBe(f.record.carId); expect(rendered.position).toEqual({ x: 10, y: 4, z: 30 });
  });
});

it.each([1.5, 2, 3])('keeps carried-forward roadside damage detached at replay time %s', time => {
  const { data } = fixture();
  data.frames[0]!.surroundings = { at: 0, walls: [{ x: 2, y: 3, z: 4, nx: 1, nz: 0, dv: 12 }], trees: [], land: [], props: [] };
  const middle = structuredClone(data.frames[1]!); middle.timeS = 1; middle.worldUtcMs -= 1000;
  data.frames.splice(1, 0, middle);
  const recording = importReplay(JSON.stringify(data), data.datasetId, data.routeHash);
  const before = structuredClone(recording);
  const sample = sampleReplay(recording, time)!;
  expect(sample.surroundings?.walls[0]?.dv).toBe(12);
  sample.surroundings!.walls[0]!.dv = 99;
  expect(recording).toEqual(before);
  expect(sampleReplay(recording, time)!.surroundings?.walls[0]?.dv).toBe(12);
});

describe('recorded cockpit driving-assist indicators', () => {
  it('preserves actual dashboard indicators at and between recorded frames, including backwards seeks', () => {
    const {vehicle, data} = fixture();
    const recorder = new ReplayRecorder(data.datasetId, data.routeHash);
    const flags = [[false, false], [false, true], [true, true], [false, false]] as const;
    const warnings = ['', 'LIMIT', 'CRUISE', ''] as const;
    for (let i = 0; i < flags.length; i++) {
      [vehicle.cruiseActive, vehicle.limiterEnabled] = flags[i]!;
      const frame = structuredClone(data.frames[0]!);
      frame.timeS = i;
      frame.worldUtcMs += 1000 * i;
      frame.vehicles[0]!.presentation = captureVehiclePresentation(vehicle);
      expect(panelWarning(vehicle, 60)).toBe(warnings[i]);
      expect(recorder.record(frame)).toBe(true);
    }
    const replay = importReplay(recorder.export(), data.datasetId, data.routeHash);
    for (const [time, warning] of [[0, ''], [1, 'LIMIT'], [1.75, 'LIMIT'], [2, 'CRUISE'], [3, ''], [2.5, 'CRUISE'], [0, '']] as const) {
      const rendered = replayVehicleState(sampleReplay(replay, time)!.vehicles[0]!);
      expect(panelWarning(rendered, 60)).toBe(warning);
    }
    expect(replay.frames[0]!.vehicles[0]!.presentation).not.toHaveProperty('cruiseActive');
    expect(replay.frames[0]!.vehicles[0]!.presentation).not.toHaveProperty('limiterEnabled');
  });
  it.each(['cruiseActive','limiterEnabled'] as const)('rejects non-boolean imported %s', key => {
    const {data} = fixture();
    Object.assign(data.frames[0]!.vehicles[0]!.presentation!, {[key]: 'true'});
    expect(() => importReplay(JSON.stringify(data), data.datasetId, data.routeHash)).toThrow(/replay/i);
  });
});

 it('validates the optional season override without guessing legacy fields',()=>{
  const {data}=fixture();const legacyBytes=new TextEncoder().encode(JSON.stringify(data)).length;data.frames[0]!.seasonNow='summer';
  expect(new TextEncoder().encode(JSON.stringify(data)).length-legacyBytes).toBeLessThanOrEqual(22);
  const loaded=importReplay(JSON.stringify(data),data.datasetId,data.routeHash);
  expect(sampleReplay(loaded,0)!.seasonNow).toBe('summer');expect(sampleReplay(loaded,1)!.seasonNow).toBe('summer');expect(sampleReplay(loaded,2)).not.toHaveProperty('seasonNow');
  for(const invalid of [null,false,1,'monsoon',{}]){Object.assign(data.frames[0]!,{seasonNow:invalid});expect(()=>importReplay(JSON.stringify(data),data.datasetId,data.routeHash)).toThrow(/season override/);}
 });

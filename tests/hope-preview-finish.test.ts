import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { PhysicsWorld } from '../src/app/physics-world';
import { createCampaign, drainCheckpointEvents, stepCampaign } from '../src/race';
import { decodeSave, encodeSave } from '../src/storage/save';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { buildRoadStrip, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { HOPE_SCORING_CHAINAGE_M as line, WorldRoute, type RoutePackage } from '../src/world/route';

const source: RoutePackage = JSON.parse(gunzipSync(readFileSync('assets/geodata/hope-chapter/route.json.gz')).toString());
const route = new WorldRoute({...source, chapterFinish: undefined});
const metadata = {id: route.id, hash: 'fixture-only', lengthM: route.length, availableLengthM: route.length, complete: false};
const def = getVehicleDefinition('atlas-v16');
const emptyActors = new Map<string, VehicleState>(), emptyIds = new Set<string>();

function setup(station: number, mode: 'campaign' | 'free-drive' = 'campaign') {
  const point = route.sample(station), offset = 1.55;
  const vehicle = createVehicleState(def, {x: point.x + offset * Math.cos(point.heading),
    y: point.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: point.z - offset * Math.sin(point.heading)});
  vehicle.heading = point.heading;
  const state = createCampaign({carId: def.id, mode, initialWeather: 'clear'});
  Object.assign(state, {progressM: station, validatedProgressM: station, checkpointM: 170000, nextCheckpointM: 180000,
    datasetId: metadata.id, routeHash: metadata.hash});
  const finish = HopePreviewFinish.create(route, true)!;
  const p = route.project(vehicle.position.x, vehicle.position.z, station, 100);
  return {state, vehicle, finish, p};
}

describe('G03/G06/G12/G16/G22/G24 Hope development finish', () => {
  it('requires a complete anchored development handoff and leaves official routes alone', () => {
    expect(HopePreviewFinish.create(route, false)).toBeNull();
    expect(HopePreviewFinish.create(new WorldRoute(source), true)).toBeNull();
    expect(HopePreviewFinish.create(new WorldRoute({...route.data, id: 'other'}), true)).toBeNull();
    const bad = structuredClone(route.data);
    bad.points.at(-1)!.sourceId = 'wrong-runout';
    expect(() => HopePreviewFinish.create(new WorldRoute(bad), true)).toThrow(/Hope/);
  });

  it('retains seventeen 10 km interval checkpoints and does not substitute the scoring line for the next one', () => {
    const state = createCampaign({carId: def.id, mode: 'free-drive'});
    const events = [];
    for (let m = 10000; m <= 170000; m += 10000) {
      state.progressM = state.validatedProgressM = m - .05;
      stepCampaign(state, dt, {progressM: m + .05, speedMps: 12, onRoad: true}, metadata);
      events.push(...drainCheckpointEvents(state));
    }
    expect(events.map(e => e.progressM)).toEqual(Array.from({length: 17}, (_, i) => (i + 1) * 10000));
    expect(state.nextCheckpointM).toBe(180000);
  });

  it.each(['airborne', 'backward', 'off-road', 'missed-checkpoint', 'jump', 'destroyed', 'unvalidated'])('rejects %s arrival', cause => {
    const {finish, vehicle, state, p} = setup(line + .02);
    vehicle.speedMps = cause === 'backward' ? -6 : 6;
    if (cause === 'airborne') vehicle.wheels.frontLeft.grounded = false;
    if (cause === 'off-road') p.distance = p.sample.width / 2 - .1;
    if (cause === 'missed-checkpoint') state.checkpointM = 160000;
    if (cause === 'destroyed') state.status = 'restart-required';
    if (cause === 'unvalidated') state.validatedProgressM = line - .1;
    finish.afterStep(state, vehicle, {...p, chainage: line - (cause === 'jump' ? 3 : .02)}, p, emptyIds);
    expect(state.finishTimeS).toBeNull();
    expect(state.status).not.toBe('finale');
  });

  it('limits approach speed without changing pose, steering, or a stronger brake request', () => {
    const {finish, vehicle, state, p} = setup(line - 60);
    vehicle.speedMps = 32;
    const input = {steer: -.2, brake: 1, throttle: 1, nitro: true, cruiseToggle: true};
    const saved = structuredClone(vehicle);
    expect(finish.beforeStep(state, vehicle, p, .3, input, emptyActors)).toMatchObject({...input, throttle: 0, nitro: false, cruiseToggle: false});
    expect(vehicle).toEqual(saved);
  });

  it('records a rival once, preserves the line clock, and restarts the dwell on pause and loss of contact', () => {
    const {finish, vehicle, state, p} = setup(line + .02);
    const rival = state.rivals[0]!;
    Object.assign(rival, {status: 'racing', progressM: line - .01, checkpointM: 170000, speedMps: 7});
    vehicle.speedMps = 6;
    finish.beforeStep(state, vehicle, p, 1, {throttle: 0, steer: 0, brake: 0}, emptyActors);
    state.elapsedS = 1;
    rival.progressM = line + .04;
    finish.afterStep(state, vehicle, p, p, emptyIds);
    state.elapsedS = 2;
    finish.afterStep(state, vehicle, {...p, chainage: line - .03}, p, emptyIds);
    expect(state.finishTimeS).toBe(2);
    expect(rival.finishTimeS).toBe(1);
    expect(rival.history.filter(event => event.kind === 'finish')).toHaveLength(1);
    expect(state.finishRank).toBeNull();
    const stop = setup(line + 60);
    const tick = () => finish.afterStep(state, stop.vehicle, stop.p, stop.p, emptyIds);
    for (let n = 0; n < 119; n++) tick();
    finish.resetDwell();
    for (let n = 0; n < 119; n++) tick();
    stop.vehicle.wheels.rearLeft.grounded = false;
    tick();
    stop.vehicle.wheels.rearLeft.grounded = true;
    for (let n = 0; n < 119; n++) tick();
    expect(state.status).toBe('finale');
    expect(tick()).toBe(true);
    expect(state.finishRank).toBe(2);
    expect(state.finishTimeS).toBe(2);
  });

  // Local strip built from the actual Hope centreline. This tests braking and
  // checkpoint logic with Rapier, not streaming, traffic or a complete traversal.
  it.each([['campaign', 1], ['campaign', .35], ['free-drive', .7]] as const)('stops %s on Water Avenue at grip %s', async (mode, grip) => {
    const {finish, state, vehicle} = setup(line - 60, mode);
    for (const rival of state.rivals) rival.releaseS = 10_000;
    state.traffic.density = 0;
    const anchor = route.sample(line);
    const strip = buildRoadStrip(Array.from({length: 171}, (_, i) => {
      const p = route.sample(line - 80 + i);
      return {...p, x: p.x - anchor.x, y: p.y - anchor.y, z: p.z - anchor.z};
    }));
    const physics = await PhysicsWorld.create(null, null, vehicle);
    try {
      physics.rebase({x: Math.round(anchor.x), y: 0, z: Math.round(anchor.z)});
      physics.addSurface({positions: Float32Array.from(strip.positions), indices: Uint32Array.from(strip.indices)}, anchor);
      let p = route.project(vehicle.position.x, vehicle.position.z, state.progressM, 120);
      let done = false, lineTime = 0;
      for (let i = 0; i < 6000 && !done; i++) {
        const input = routeFollowingControl(vehicle, route, {progressM: p.chainage, laneOffsetM: 1.55,
          targetSpeedMps: 18, endM: route.length, grip}).input;
        const controlled = finish.beforeStep(state, vehicle, p, grip, input, emptyActors);
        physics.step(controlled, {grip, gradeRad: Math.atan(p.sample.grade)});
        const after = route.project(vehicle.position.x, vehicle.position.z, state.progressM, 120);
        stepCampaign(state, dt, {progressM: after.chainage, onRoad: true, speedMps: vehicle.speedMps}, metadata);
        done = finish.afterStep(state, vehicle, p, after, emptyIds);
        if (p.chainage < line && after.chainage >= line) lineTime = state.elapsedS;
        p = after;
      }
      expect(done, JSON.stringify({p, status: state.status, speed: vehicle.speedMps, lineTime})).toBe(true);
      expect(p.chainage - line).toBeGreaterThan(45);
      expect(p.chainage - line).toBeLessThan(72);
      expect(physics.impactCount).toBe(0);
      expect(physics.belowStreamedFloor(vehicle.position.y)).toBe(false);
      expect(physics.belowStreamedFloor(vehicle.position.y - 10)).toBe(true);
      expect(state.checkpointM).toBe(170000);
      expect(state.nextCheckpointM).toBe(180000);
      expect(state.elapsedS - lineTime).toBeGreaterThan(1);
      expect(state.finishTimeS).toBe(mode === 'campaign' ? lineTime : null);
      expect(state.finishRank).toBe(mode === 'campaign' ? 1 : null);
      expect(finish.result(state)).toContain('Hope');
      if (mode === 'campaign') for (const field of ['Place 1/16', 'Top speed', 'Energy used', 'Damage', 'Retries']) expect(finish.result(state, vehicle)).toContain(field);
      const saved = await encodeSave({schemaVersion: 1, releaseId: 'development-v0.1', datasetId: route.id, routeHash: metadata.hash,
        campaign: state, vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1'});
      const restored = await decodeSave<VehicleState>(saved, {datasetId: route.id, routeHash: metadata.hash});
      finish.validateRestore(restored.campaign, restored.vehicle);
      if (mode === 'campaign') {
        restored.campaign.finishRank = 3;
        expect(() => finish.validateRestore(restored.campaign, restored.vehicle)).toThrow(/inconsistent/);
      }
    } finally { physics.dispose(); }
  });
});

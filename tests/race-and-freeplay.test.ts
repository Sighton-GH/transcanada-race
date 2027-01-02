import { describe, expect, it } from 'vitest';
import { createCampaign, getStandings, hasPolice, isRace, jumpTo, landingM, mayJump, mayUseAutopilot, openRoad, raceStarted, setPolice, setTimeOfDay, skyUtcMs, stepCampaign, JUMP_FINISH_ROOM_M } from '../src/race';
import type { CampaignOptions, CampaignState, PlayerTelemetry, RouteMetadata } from '../src/race';
import { summariseRace } from '../src/race/results';
import { checkpointStart } from '../src/race/checkpoint-start';
import { collectFilm } from '../src/vehicles/road-film';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { decodeSave, encodeSave, validateSnapshot, type GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState, getVehicleDefinition, validateVehicleState, type VehicleState } from '../src/vehicles';

// D03/D13/D20, G02/G09/G11/G12: a race is always against the field and with police; Freeplay chooses, and goes on from anywhere.
const carId = VEHICLES[0]!.id, FINISH = 200_000;
const drive = (options: Partial<CampaignOptions> = {}) => createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 9, startUtcMs: Date.UTC(2026, 6, 15, 18), ...options });
const free = (options: Partial<CampaignOptions> = {}) => drive({ mode: 'free-drive', ...options });
const meta: RouteMetadata = { id: 'mode-fixture', hash: 'fixture', lengthM: FINISH + 500, availableLengthM: FINISH + 500, complete: true, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES, chapters: [{ id: 'canyon-run', startM: 90_000 }], placeCheckpoints: [{ id: 'hope', name: 'Hope', startM: 90_000 }] };
/** A straight, level road due north. */
const road = { length: FINISH + 500, undivided: false, sample: (chainage: number) => ({ x: 0, y: 0, z: chainage, heading: 0, grade: 0, width: 11, chainage, lat: 50, lon: -120 }) as never };
const step = (state: CampaignState, over: Partial<PlayerTelemetry> = {}, seconds = .1) => stepCampaign(state, seconds, { progressM: state.progressM + 3, speedMps: 30, distanceDeltaM: 3, onRoad: true, ...over }, meta);
const snapshot = (campaign: CampaignState, vehicle: VehicleState = createVehicleState(carId)): GameSnapshot => ({ schemaVersion: 1, releaseId: 'mode-fixture', datasetId: campaign.datasetId ?? 'x', routeHash: campaign.routeHash ?? 'x', campaign, vehicle, globalPosition: { lat: 50, lon: -120, height: 5 }, settingsRef: 'settings:v1' });

describe('what a mode always has, and what it leaves open', () => {
  it('gives a race its field and police whatever was asked, and no autopilot or jump', () => {
    const race = drive({ police: false, rivals: false }); expect(race.rivals).toHaveLength(15); expect(hasPolice(race)).toBe(true); expect(isRace(race)).toBe(true); expect(mayUseAutopilot(race)).toBe(false); expect(mayJump(race)).toBe(false);
    setPolice(race, false); expect(hasPolice(race)).toBe(true); expect('police' in race).toBe(false);
  });
  it.each([[false, false], [true, false], [false, true], [true, true]])('gives a Freeplay police %s and rivals %s, as chosen, and saves them', async (police, rivals) => {
    const state = free({ police, rivals }); expect(hasPolice(state)).toBe(police); expect(state.rivals).toHaveLength(rivals ? 15 : 0); expect(mayUseAutopilot(state)).toBe(true); expect(mayJump(state)).toBe(true); expect(state.story.visible).toBe(false);
    const loaded = (await decodeSave(await encodeSave(snapshot(state)))).campaign; expect(loaded).toEqual(JSON.parse(JSON.stringify(state)));
  });
  it('sends police after a Freeplay driver only while they are on', () => {
    const state = free({ police: true }), reckless = { collisionSeverity: 1, collisionWith: 'vehicle' as const, witness: 'police' as const }; for (let i = 0; i < 3; i++) step(state, reckless); expect(state.pursuit.heat).toBeGreaterThan(0);
    setPolice(state, false); step(state, reckless); expect(state.pursuit).toMatchObject({ heat: 0, stage: 'calm', requestedGroundUnits: 0 }); setPolice(state, true); step(state, reckless); expect(state.pursuit.heat).toBeGreaterThan(0);
  });
  it('never gives a Freeplay a place, not even among rivals', () => { expect(summariseRace(free({ rivals: true })).rank).toBeNull(); expect(summariseRace(drive()).rank).not.toBeNull(); });
  it('opens races and free drives from before the two modes as they were, and refuses what no drive can be', () => {
    const old = free(); expect('police' in old || 'jumps' in old).toBe(false); validateSnapshot(snapshot(old)); expect(hasPolice(old)).toBe(false); validateSnapshot(snapshot(drive()));
    for (const bad of [{ ...drive(), police: true as const }, { ...free(), police: 'yes' as never }, { ...drive(), jumps: 1 }, { ...free(), jumps: 0 }, { ...drive(), rivals: [] }, { ...free({ rivals: true }), rivals: free({ rivals: true }).rivals.slice(1) }]) expect(() => validateSnapshot(snapshot(bad))).toThrow();
  });
});

describe('where a jump lands', () => {
  it('stands where the player pointed, from the first metre to two kilometres before the finish', () => {
    expect(landingM(123_456.7, FINISH)).toBe(123_456.7); expect(landingM(-50, FINISH)).toBe(0); expect(landingM(1e9, FINISH)).toBe(FINISH - JUMP_FINISH_ROOM_M); expect(() => landingM(NaN, FINISH)).toThrow();
  });
  it('moves as little as it can to keep out of roadworks, and keeps the whole grid out of them', () => {
    const works = (m: number) => m > 50_000 && m < 50_600; expect(landingM(50_100, FINISH, false, works)).toBe(50_000); expect(landingM(50_500, FINISH, false, works)).toBe(50_600);
    const grid = landingM(50_100, FINISH, true, works); for (let d = 0; d <= 190; d += 10) expect(works(grid + d)).toBe(false); expect(Math.abs(grid - 50_100)).toBeLessThan(501);
  });
});

describe('going on from another place', () => {
  const used = () => { const car = createVehicleState(carId); Object.assign(car, { fuelL: 5, nitro: 3, distanceM: 88_000, fuelUsedL: 60, speedMps: 70, elapsedS: 900, limiterEnabled: true, limiterTargetMps: 25, temperatureC: 118 }); car.damage.body = .3; car.damage.structure = .2; car.wear = { engine: .4, brakes: .5, suspension: .1 }; car.wheels.frontLeft.wear = .33; car.cosmetics.paint = '#123456'; car.tuning.aero = 1.1; return car; };
  const driven = (options: Partial<CampaignOptions> = {}) => { const state = free({ police: true, weatherModel: 'regional', timeOfDay: 'cycle', ...options }); if (state.rivals.length) for (const rival of state.rivals) rival.status = 'racing'; for (let i = 0; i < 400; i++) step(state); state.pursuit.heat = 80; state.pursuit.stage = 'intense'; state.wallet!.credits = 777; return state; };
  it('takes the car as it is, with a full tank, and leaves the chase and the traffic behind', () => {
    const from = driven(), car = used(), was = structuredClone([from, car]), { campaign, vehicle } = jumpTo(from, car, road, 150_250, meta.chapters);
    expect([from, car]).toEqual(was); expect(validateVehicleState(vehicle)).toBe(true); validateSnapshot(snapshot(campaign, vehicle));
    expect(vehicle).toMatchObject({ speedMps: 0, fuelL: getVehicleDefinition(carId).fuelCapacityL, distanceM: 88_000, fuelUsedL: 60, limiterEnabled: true, limiterTargetMps: 25, damage: car.damage, wear: car.wear, cosmetics: car.cosmetics, tuning: car.tuning }); expect(vehicle.wheels.frontLeft.wear).toBe(.33);
    // In a lane of the road, on its wheels, facing along it.
    expect(vehicle.position.z).toBe(150_250); expect(Math.abs(vehicle.position.x)).toBeLessThan(5.5); expect(vehicle.heading).toBe(0);
    expect(campaign).toMatchObject({ status: 'racing', progressM: 150_250, validatedProgressM: 150_250, nextCheckpointM: 160_000, elapsedS: from.elapsedS, worldUtcMs: from.worldUtcMs, weather: from.weather, jumps: 1, police: true, runId: from.runId });
    expect(campaign.pursuit).toMatchObject({ stage: 'calm', heat: 0, difficulty: from.pursuit.difficulty }); expect(campaign.traffic.agents).toEqual([]); expect(campaign.worldActors).toBeUndefined(); expect(campaign.wallet!.credits).toBe(777); expect(skyUtcMs(campaign)).toBe(skyUtcMs(from));
  });
  it('preserves actual collected road film across a map jump and checkpoint recovery', () => {
    const car=used(), env={precipitation:{kind:'snow' as const,wetness:1,intensity:1},ambientTemperatureC:-4};
    for(let i=0;i<100;i++)collectFilm(car,env,30,1);
    car.speedMps=0;for(let i=0;i<90;i++)collectFilm(car,env,0,1);
    const saved=JSON.parse(JSON.stringify(car)) as VehicleState;
    expect(validateVehicleState(saved)).toBe(true);expect(saved.film!.dirt).toBeGreaterThan(0);expect(saved.film!.snow).toBeGreaterThan(0);expect(saved.film!.bonnet).toBeGreaterThan(0);
    const jumped=jumpTo(free(),saved,road,150_000).vehicle;
    const run=free();run.progressM=100_000;const recovered=checkpointStart(run,saved,road,()=>false);
    for(const result of [jumped,recovered]){
      expect(result.film).toEqual(saved.film);expect(result.film).not.toBe(saved.film);expect(validateVehicleState(result)).toBe(true);
    }
    expect(jumped.fuelL).toBe(getVehicleDefinition(carId).fuelCapacityL);expect(recovered.fuelL).toBe(saved.fuelL);
    expect(recovered.temperatureC).toBe(saved.temperatureC);expect(jumped.temperatureC).toBeLessThan(saved.temperatureC);
    delete saved.film;expect(jumpTo(free(),saved,road,150_000).vehicle.film).toBeUndefined();
    expect(checkpointStart(run,saved,road,()=>false).film).toBeUndefined();
  });
  it('pays for nothing that was jumped over, forward or back, and counts on from there', () => {
    const { campaign } = jumpTo(driven(), used(), road, 150_250, meta.chapters), credits = campaign.wallet!.credits; step(campaign); expect(campaign.checkpointEvents).toEqual([]); expect(campaign.wallet!.credits - credits).toBeLessThan(5); expect(campaign.story.visible).toBe(false);
    campaign.progressM = campaign.validatedProgressM = 159_999; step(campaign); expect(campaign.checkpointEvents.map(event => event.id)).toEqual(['km-160']);
    const back = jumpTo(campaign, used(), road, 20_000, meta.chapters).campaign; expect(back).toMatchObject({ jumps: 2, checkpointM: 20_000, nextCheckpointM: 30_000, checkpointEvents: [] }); step(back); expect(back.validatedProgressM).toBeCloseTo(20_003, 6);
  });
  it('goes on from the end of the road, but not from a wreck or a race', () => {
    const arrived = driven(); arrived.status = 'coverage-end'; expect(jumpTo(arrived, used(), road, 1000).campaign.status).toBe('racing');
    const wreck = used(); wreck.destroyed = true; expect(() => jumpTo(driven(), wreck, road, 1000)).toThrow(/totalled/); expect(() => jumpTo(drive(), used(), road, 1000)).toThrow(/Freeplay/);
  });
  it('lines the whole field up again there, for a start of its own', async () => {
    const from = driven({ rivals: true }); from.rivals[3]!.status = 'failed'; from.rivals[4]!.vehicle.fuelL = 0;
    const { campaign, vehicle } = jumpTo(from, used(), road, 120_000, meta.chapters); validateSnapshot(snapshot(campaign, vehicle)); await encodeSave(snapshot(campaign, vehicle));
    expect(raceStarted(campaign)).toBe(false); expect(campaign.elapsedS).toBe(0); expect(campaign.worldUtcMs).toBe(from.worldUtcMs); expect(skyUtcMs(campaign)).toBeCloseTo(skyUtcMs(from), 3); expect(campaign.weather.nextChangeS).toBeCloseTo(from.weather.nextChangeS - from.elapsedS, 6);
    expect(campaign.rivals.map(r => [r.id, r.carId])).toEqual(from.rivals.map(r => [r.id, r.carId])); expect(campaign.rivals.every(r => r.status === 'racing' && r.energy === 1 && r.finishTimeS === null && r.progressM > 120_000 && r.progressM < 120_200 && r.checkpointM === 120_000)).toBe(true);
    // Nobody stands in anybody, the player at the back.
    const cars = [vehicle, ...campaign.rivals.map(r => r.vehicle)]; for (const a of cars) for (const b of cars) if (a !== b) expect(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)).toBeGreaterThan(3); expect(getStandings(campaign).at(-1)!.id).toBe('player');
    // The sky a held time shows stays held.
    setTimeOfDay(from, 'night'); expect(skyUtcMs(jumpTo(from, used(), road, 120_000).campaign)).toBe(skyUtcMs(from));
  });
  it('fills the road there with traffic, and none of it close behind a standing car', () => {
    let behind = 0, all = 0; for (let seed = 1; seed <= 40; seed++) { const { campaign } = jumpTo(driven({ seed }), used(), road, 120_000), at = 120_000; openRoad(campaign, { ...meta, trafficPerKm: 12, trafficBodies: 31 }); all += campaign.traffic.agents.length;
      for (const agent of campaign.traffic.agents) { if (agent.direction > 0) { expect(Math.abs(agent.progressM - at)).toBeGreaterThan(55); if (agent.progressM < at) { behind++; expect(at - agent.progressM).toBeGreaterThanOrEqual(260); } } } }
    expect(all).toBeGreaterThan(200); expect(behind).toBeLessThan(all / 4);
  });
});

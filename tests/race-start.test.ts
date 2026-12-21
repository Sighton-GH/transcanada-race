import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createCampaign, getStandings, setPaused, stepCampaign } from '../src/race/campaign';
import {
  COUNT_FROM, GRID_HOLD_S, START_HOLD_S, countdownCue, createRaceStart, raceStarted, raceStartView, restartCount, validRaceStart, type CountdownCue,
} from '../src/race/race-start';
import { GRID_ROW_M, GRID_STAGGER_M, gridOrder, lineUpField, migrateQueuedStart, startGridSlots, type GridRoute } from '../src/ai/start-grid';
import { StartCountdown, heldAtStart } from '../src/app/start-countdown';
import { decodeSave, encodeSave, validateSnapshot, type GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState, getVehicleDefinition, type VehicleInput } from '../src/vehicles';
import { WorldRoute, type RoutePackage, type RouteSample, type WorldManifest } from '../src/world/route';
import type { RouteMetadata } from '../src/race/types';

// Explicit synthetic fixtures, never packaged as geographic production data.
const world: RouteMetadata = { id: 'synthetic-start-fixture', hash: 'fixture-sha', lengthM: 100_000, availableLengthM: 100_000, complete: false, progressIsContinuous: true };
const options = { carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(v => v.id), seed: 77, startUtcMs: Date.UTC(2026, 5, 21, 14) };
const DT = 1 / 120;
const still = { progressM: 0, speedMps: 0, onRoad: true };
function straight(widthM: number, undivided: boolean, length = 5000): GridRoute {
  return { undivided, length, sample: (chainage: number) => ({ chainage, x: 0, y: 0, z: chainage, heading: 0, grade: 0, width: widthM }) as RouteSample };
}
const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
const devRoad = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);

describe('D03/G09/G17 standing start countdown', () => {
  it('shows the grid, counts 3, 2, 1 and gives GO on fixed ticks while the race clock waits', () => {
    const campaign = createCampaign(options); campaign.start = createRaceStart();
    const cues: (CountdownCue | null)[] = [countdownCue(campaign)];
    let ticks = 0;
    while (!raceStarted(campaign)) {
      expect(campaign.elapsedS).toBe(0);
      stepCampaign(campaign, DT, still, world); ticks++;
      const cue = countdownCue(campaign); if (cue !== cues.at(-1)) cues.push(cue);
      expect(ticks).toBeLessThan(10_000);
    }
    // GO on the tick that completes the hold; that tick does not run the race clock.
    expect(ticks).toBe(Math.round(START_HOLD_S / DT));
    expect(campaign.elapsedS).toBe(0);
    expect(raceStartView(campaign)).toEqual({ started: true, cue: 'GO', remainingS: 0 });
    for (let i = 0; i < 150; i++) { stepCampaign(campaign, DT, still, world); const cue = countdownCue(campaign); if (cue !== cues.at(-1)) cues.push(cue); }
    expect(cues).toEqual(['ready', '3', '2', '1', 'GO', null]);
    expect(campaign.elapsedS).toBeCloseTo(150 * DT, 9);
  });
  it('reports the seconds left and freezes the count while paused', () => {
    const campaign = createCampaign(options); campaign.start = createRaceStart();
    for (let i = 0; i < 240; i++) stepCampaign(campaign, DT, still, world);
    expect(raceStartView(campaign)).toMatchObject({ started: false, cue: '3' });
    expect(raceStartView(campaign).remainingS).toBeCloseTo(START_HOLD_S - 2, 9);
    setPaused(campaign, true);
    for (let i = 0; i < 600; i++) stepCampaign(campaign, DT, still, world);
    expect(campaign.start.heldS).toBeCloseTo(2, 9); expect(raceStarted(campaign)).toBe(false);
  });
  it('starts the count again from 3 after an interruption and from the grid after a restore', () => {
    const campaign = createCampaign(options); campaign.start = { heldS: GRID_HOLD_S + 2.4 };
    expect(countdownCue(campaign)).toBe('1');
    restartCount(campaign); expect(campaign.start.heldS).toBe(GRID_HOLD_S); expect(countdownCue(campaign)).toBe(String(COUNT_FROM));
    campaign.start.heldS = .7; restartCount(campaign); expect(campaign.start.heldS).toBe(.7);
    restartCount(campaign, true); expect(campaign.start.heldS).toBe(0); expect(countdownCue(campaign)).toBe('ready');
    campaign.start.heldS = START_HOLD_S; restartCount(campaign, true); expect(raceStarted(campaign)).toBe(true);
  });
  it('treats a campaign without a standing start (free drive, older saves) as already started', () => {
    const campaign = createCampaign({ ...options, mode: 'free-drive' });
    expect(raceStarted(campaign)).toBe(true); expect(countdownCue(campaign)).toBeNull();
    expect(raceStartView(campaign)).toEqual({ started: true, cue: null, remainingS: 0 });
    stepCampaign(campaign, DT, still, world); expect(campaign.elapsedS).toBeCloseTo(DT, 12);
  });
  it('holds the pedals on the brake before GO but keeps steering', () => {
    const input: VehicleInput = { throttle: 1, brake: 0, steer: -.4, nitro: true, reverse: true, handbrake: true, cruiseToggle: true, shiftUp: true, shiftDown: true };
    expect(heldAtStart(input)).toEqual({ throttle: 0, brake: 1, steer: -.4, nitro: false, reverse: false, handbrake: false, cruiseToggle: false, shiftUp: false, shiftDown: false });
  });
  it('shows each cue and sounds 3, 2, 1 and GO once each, and shows nothing off the drive', () => {
    const campaign = createCampaign(options); campaign.start = createRaceStart();
    const view = { countdown: vi.fn() }, sound = { playUI: vi.fn() }, presenter = new StartCountdown();
    for (let i = 0; i < 700; i++) { presenter.present(campaign, view, sound); stepCampaign(campaign, DT, still, world); }
    expect(sound.playUI.mock.calls.map(call => call[0])).toEqual(['countdown', 'countdown', 'countdown', 'go']);
    expect([...new Set(view.countdown.mock.calls.map(call => call[0]))]).toEqual(['ready', '3', '2', '1', 'GO', null]);
    expect(presenter.present(null, view, sound)).toBeNull(); expect(view.countdown).toHaveBeenLastCalledWith(null);
  });
});

describe('D03/D39/G09 start grid', () => {
  it('stands sixteen cars two abreast in staggered rows with the player at the back on the right', () => {
    const route = straight(8, false), slots = startGridSlots(route, 100);
    expect(slots).toHaveLength(16);
    expect(slots.at(-1)).toMatchObject({ index: 15, chainageM: 100, lane: 0 });
    expect(slots.at(-2)).toMatchObject({ chainageM: 100 + GRID_STAGGER_M, lane: 1 });
    expect(slots[0]).toMatchObject({ chainageM: 100 + 7 * GRID_ROW_M + GRID_STAGGER_M, lane: 1 });
    for (const [i, a] of slots.entries()) for (const b of slots.slice(i + 1)) expect(Math.hypot(a.chainageM - b.chainageM, a.lateralM - b.lateralM)).toBeGreaterThan(5);
    expect(new Set(slots.map(slot => slot.lane))).toEqual(new Set([0, 1]));
  });
  it('lines up single file on a two-way road with one lane each way', () => {
    const slots = startGridSlots(straight(7.5, true), 15);
    expect(new Set(slots.map(slot => slot.lane))).toEqual(new Set([0]));
    expect(slots.map(slot => slot.chainageM)).toEqual(Array.from({ length: 16 }, (_, i) => 15 + (15 - i) * GRID_ROW_M));
    expect(new Set(slots.map(slot => slot.lateralM)).size).toBe(1); expect(slots[0]!.lateralM).toBeGreaterThan(0);
  });
  it('places every rival on its slot of the real road at once, fastest first, and arms the countdown', () => {
    const campaign = createCampaign(options), order = gridOrder(campaign.rivals).map(rival => rival.id);
    const playerSlot = lineUpField(campaign, devRoad, 0);
    expect(playerSlot).toMatchObject({ index: 15, chainageM: 0, lane: 0 });
    expect(campaign.start).toEqual({ heldS: 0 });
    expect(campaign.rivals.every(rival => rival.status === 'racing' && rival.releaseS === 0 && rival.progressM > 0)).toBe(true);
    const byProgress = [...campaign.rivals].sort((a, b) => b.progressM - a.progressM || (b.lane - a.lane));
    expect(byProgress.map(rival => rival.id)).toEqual(order);
    expect(gridOrder(campaign.rivals)[0]!.traits.pace).toBeGreaterThanOrEqual(gridOrder(campaign.rivals).at(-1)!.traits.pace);
    // The player stands where the game spawns them (src/app/game.ts spawnVehicle).
    const start = devRoad.sample(0), offset = Math.min(2.2, start.width * .23);
    const cars = [{ x: start.x + Math.cos(start.heading) * offset, z: start.z - Math.sin(start.heading) * offset }, ...campaign.rivals.map(rival => rival.vehicle.position)];
    for (const [i, a] of cars.entries()) for (const b of cars.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(4.5);
    for (const rival of campaign.rivals) {
      const p = rival.vehicle.position, projected = devRoad.project(p.x, p.z, rival.progressM, 20), def = getVehicleDefinition(rival.carId);
      expect(Math.abs(projected.chainage - rival.progressM)).toBeLessThan(.5);
      expect(projected.distance).toBeLessThan(projected.sample.width / 2 - def.widthM / 2);
      expect(rival.history.filter(entry => entry.kind === 'grid')).toHaveLength(1);
    }
    expect(getStandings(campaign).at(-1)!.id).toBe('player');
    expect(() => lineUpField({ ...campaign, elapsedS: 3 }, devRoad, 0)).toThrow(/new race/);
    expect(() => lineUpField(createCampaign({ ...options, mode: 'free-drive' }), devRoad, 0)).toThrow(/new race/);
  });
  it('lines up a save from before the standing start that was made on the start line, and leaves others alone', () => {
    const queued = createCampaign(options);
    expect(queued.rivals.every(rival => rival.status === 'queued')).toBe(true);
    expect(migrateQueuedStart(queued, devRoad)).toBe(true);
    expect(queued.start).toEqual({ heldS: 0 }); expect(queued.rivals.every(rival => rival.status === 'racing')).toBe(true);
    expect(migrateQueuedStart(queued, devRoad)).toBe(false);
    const running = createCampaign(options); running.elapsedS = 12; const before = structuredClone(running);
    expect(migrateQueuedStart(running, devRoad)).toBe(false); expect(running).toEqual(before);
    const released = createCampaign(options); released.rivals[0]!.status = 'racing';
    expect(migrateQueuedStart(released, devRoad)).toBe(false); expect(released.start).toBeUndefined();
  });
});

describe('G12 standing start persistence', () => {
  function snapshot(): GameSnapshot {
    const campaign = createCampaign(options); lineUpField(campaign, devRoad, 0);
    return { schemaVersion: 1, releaseId: 'unit-fixture-build', datasetId: 'synthetic-world', routeHash: 'synthetic-hash', campaign, vehicle: createVehicleState(options.carId), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' };
  }
  it('round trips a grid save and a save after GO', async () => {
    const grid = snapshot(); grid.campaign.start!.heldS = 2.25;
    expect(await decodeSave(await encodeSave(grid))).toEqual(grid);
    const racing = snapshot(); racing.campaign.start!.heldS = START_HOLD_S; racing.campaign.elapsedS = 42; racing.campaign.worldUtcMs += 42_000;
    expect((await decodeSave(await encodeSave(racing))).campaign.start).toEqual({ heldS: START_HOLD_S });
  });
  it('rejects an impossible start state', () => {
    for (const heldS of [-1, START_HOLD_S + .1]) { const bad = snapshot(); bad.campaign.start!.heldS = heldS; expect(() => validateSnapshot(bad)).toThrow(/race start/); }
    const clockRunning = snapshot(); clockRunning.campaign.elapsedS = 1; clockRunning.campaign.worldUtcMs += 1000; expect(() => validateSnapshot(clockRunning)).toThrow(/race start/);
    const freeDrive = snapshot(); freeDrive.campaign.mode = 'free-drive'; freeDrive.campaign.rivals = []; expect(() => validateSnapshot(freeDrive)).toThrow(/race start/);
    expect(validRaceStart({ heldS: 0 })).toBe(true); expect(validRaceStart(null)).toBe(false); expect(validRaceStart([])).toBe(false);
  });
});

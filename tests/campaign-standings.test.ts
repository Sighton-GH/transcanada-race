import { describe, expect, it } from 'vitest';
import { createCampaign, getStandings, stepCampaign } from '../src/race/campaign';
import { VEHICLES } from '../src/vehicles';
import type { CampaignState, PlayerTelemetry, RouteMetadata } from '../src/race/types';

const route: RouteMetadata = { id: 'synthetic-standings-fixture', hash: 'fixture-sha', lengthM: 1_000_000, availableLengthM: 1_000_000, complete: true, progressIsContinuous: true, region: 'Coastal British Columbia' };
const carId = VEHICLES[0]!.id;
const options = { carId, vehicleIds: VEHICLES.map(v => v.id), seed: 1234, startUtcMs: Date.UTC(2026, 5, 21, 14) };
const stationary: PlayerTelemetry = { progressM: 0, speedMps: 0, onRoad: true, damage: 0, energyFraction: 1 };
const compareIds = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function stepStationary(state: CampaignState, seconds: number): void {
  const dt = 1 / 120;
  for (let i = 0; i < Math.round(seconds / dt); i++) stepCampaign(state, dt, stationary, route);
}

describe('campaign standings ordering', () => {
  it('places the active player ahead of every queued rival at the physical race start', () => {
    const state = createCampaign(options);
    expect(state.elapsedS).toBe(0);
    expect(state.rivals.every(r => r.status === 'queued')).toBe(true);
    const expectedQueued = [...state.rivals].sort((a, b) => a.releaseS - b.releaseS || compareIds(a.id, b.id)).map(r => r.id);
    expect(getStandings(state).map(r => r.id)).toEqual(['player', ...expectedQueued]);
  });

  it('keeps released leading rivals ahead of the player while queued rivals remain behind', () => {
    const state = createCampaign(options);
    stepStationary(state, 4);
    const racing = state.rivals.filter(r => r.status === 'racing');
    expect(racing.length).toBeGreaterThan(0);
    expect(racing.some(r => r.progressM > 0)).toBe(true);
    const standings = getStandings(state);
    const positions = new Map(standings.map((row, index) => [row.id, index] as [string, number]));
    const playerPosition = positions.get('player')!;
    for (const rival of racing) expect(positions.get(rival.id)!).toBeLessThan(playerPosition);
    for (const rival of state.rivals.filter(r => r.status === 'queued')) expect(positions.get(rival.id)!).toBeGreaterThan(playerPosition);
    const leader = racing.reduce((a, b) => a.progressM >= b.progressM ? a : b);
    expect(standings[0]!.id).toBe(leader.id);
  });

  it('orders an active zero-progress tie ahead of queued entrants and queued entrants by release then id', () => {
    const state = createCampaign(options);
    const active = state.rivals[0]!;
    active.status = 'racing';
    active.progressM = 0;
    state.rivals[14]!.releaseS = state.rivals[1]!.releaseS;
    const standings = getStandings(state);
    const positions = new Map(standings.map((row, index) => [row.id, index] as [string, number]));
    const firstQueuedPosition = Math.min(...state.rivals.filter(r => r.status === 'queued').map(r => positions.get(r.id)!));
    expect(positions.get(active.id)!).toBeLessThan(firstQueuedPosition);
    const expectedQueued = state.rivals.filter(r => r.status === 'queued').sort((a, b) => a.releaseS - b.releaseS || compareIds(a.id, b.id)).map(r => r.id);
    expect(standings.filter(r => r.status === 'queued').map(r => r.id)).toEqual(expectedQueued);
  });

  it('sorts finishers by finish time and keeps failed entrants behind every viable entrant', () => {
    const state = createCampaign(options);
    const firstFinish = state.rivals[0]!;
    const secondFinish = state.rivals[1]!;
    const active = state.rivals[2]!;
    const queued = state.rivals[3]!;
    const failed = state.rivals[4]!;
    firstFinish.status = 'finished'; firstFinish.finishTimeS = 100; firstFinish.progressM = route.lengthM;
    secondFinish.status = 'finished'; secondFinish.finishTimeS = 120; secondFinish.progressM = route.lengthM;
    active.status = 'racing'; active.progressM = 500;
    failed.status = 'failed'; failed.progressM = 900;
    state.validatedProgressM = 600;
    let ids = getStandings(state).map(r => r.id);
    expect(ids.slice(0, 2)).toEqual([firstFinish.id, secondFinish.id]);
    expect(ids.indexOf(active.id)).toBeLessThan(ids.indexOf(queued.id));
    expect(ids.indexOf(queued.id)).toBeLessThan(ids.indexOf(failed.id));
    expect(ids.at(-1)).toBe(failed.id);
    state.status = 'cinematic'; state.finishTimeS = 110;
    ids = getStandings(state).map(r => r.id);
    expect(ids.slice(0, 3)).toEqual([firstFinish.id, 'player', secondFinish.id]);
    expect(ids.at(-1)).toBe(failed.id);
  });

  it('returns identical standings for a cloned state without mutating either state', () => {
    const state = createCampaign(options);
    state.validatedProgressM = 10;
    state.rivals[0]!.status = 'racing'; state.rivals[0]!.progressM = 25;
    state.rivals[1]!.status = 'finished'; state.rivals[1]!.finishTimeS = 90;
    state.rivals[2]!.status = 'failed';
    const before = structuredClone(state);
    const expected = getStandings(state);
    const cloned = structuredClone(state);
    expect(getStandings(cloned)).toEqual(expected);
    expect(state).toEqual(before);
    expect(cloned).toEqual(before);
  });
});

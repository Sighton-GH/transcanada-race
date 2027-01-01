import { expect, it } from 'vitest';
import { raceMetadata } from '../src/app/race-route';
import { createCampaign, stepCampaign, type RouteMetadata } from '../src/race';
import { RACE_SECTIONS } from '../src/race/legs';
import { SPEEDING_GRACE_S } from '../src/ai/pursuit';
import { postedSpeedAt } from '../src/world/road-signs';
const base: RouteMetadata = { id: 'joined-route-fixture', hash: 'fixture', lengthM: 950_000, availableLengthM: 950_000, complete: true };
const golden = RACE_SECTIONS.find(s => s.leg.id === 'golden-banff')!;

it('uses the posted limits in section-local metres, including a change within a leg', () => {
  const route = raceMetadata(base, golden.startM + 5000);
  expect(route.roadSpeedMps! * 3.6).toBeCloseTo(100);
  expect(route.roadSpeedAt!(golden.startM + 22_842) * 3.6).toBeCloseTo(100);
  expect(route.roadSpeedAt!(golden.startM + 22_843) * 3.6).toBeCloseTo(90);
  for (const section of RACE_SECTIONS) for (const localM of [0, 250, 5000]) {
    const progress = section.startM + localM;
    expect(route.roadSpeedAt!(progress) * 3.6).toBeCloseTo(postedSpeedAt(section.leg.routeId, localM));
  }
});

it('applies the live location limit rather than the last metadata refresh in the pursuit simulation', () => {
  const state = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', police: true, difficulty: 'balanced' });
  state.traffic.density = 0;
  const boundary = golden.startM + 22_843;
  // A stale 100-km/h snapshot, just past the sign changing to 90. 140 is above the
  // game's 1.5x threshold for 90, but not for 100. This must count without a refresh.
  const route = { ...raceMetadata(base, boundary - 1), roadSpeedMps: 100 / 3.6, chapters: [], placeCheckpoints: [] };
  state.progressM = state.validatedProgressM = boundary + .1;
  state.nextCheckpointM = Math.ceil(boundary / 10_000) * 10_000;
  const dt = 1 / 120, speedMps = 140 / 3.6;
  for (let i = 0; i < (SPEEDING_GRACE_S + .1) / dt; i++) {
    stepCampaign(state, dt, { progressM: state.progressM + speedMps * dt, speedMps, onRoad: true }, route);
  }
  expect(state.pursuit.wanted?.offences).toBe(1);
  expect(state.pursuit.wanted?.lastEvent).toBe('speeding');
  const before = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', police: true, difficulty: 'balanced' });
  before.traffic.density = 0;
  before.progressM = before.validatedProgressM = boundary - 500;
  before.nextCheckpointM = Math.ceil(before.progressM / 10_000) * 10_000;
  // Conversely, stale 90 must not cause a false offence while still in the 100 zone.
  for (let i = 0; i < (SPEEDING_GRACE_S + .1) / dt; i++) {
    stepCampaign(before, dt, { progressM: before.progressM + speedMps * dt, speedMps, onRoad: true }, { ...route, roadSpeedMps: 90 / 3.6 });
  }
  expect(before.pursuit.wanted?.offences).toBe(0);
});

import { describe, expect, it } from 'vitest';
import { createPursuit, stepPursuit, wantedUnits, wantedHeat, wantedMessage, pursuitStatusLabel, PURSUIT_PRESETS, SPEEDING_GRACE_S } from '../src/ai/pursuit';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { validateSnapshot } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import type { PlayerTelemetry, PursuitState, RouteMetadata } from '../src/race/types';

// Wanted level: police come after the player once enough laws are broken, and more units come
// for more offences (src/ai/pursuit.ts). All synthetic, no route geometry.
const DT = 1 / 120, LIMIT = 27.8;
const cruise = (speedMps: number, extra: Partial<PlayerTelemetry> = {}): PlayerTelemetry => ({ progressM: 0, speedMps, distanceDeltaM: 0, ...extra });
function run(state: PursuitState, seconds: number, player: PlayerTelemetry, clock = { t: 0 }): void {
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { clock.t += DT; stepPursuit(state, DT, clock.t, player, true, LIMIT); }
}
const offences = (state: PursuitState) => state.wanted!.offences;

describe('wanted level: offences start a chase past a threshold', () => {
  it('counts the rest at once when speeding that has counted goes on to twice or three times the limit', () => {
    const state = createPursuit('balanced'); run(state, SPEEDING_GRACE_S + .1, cruise(LIMIT * 1.6)); expect(offences(state)).toBe(1);
    run(state, .1, cruise(LIMIT * 2.1)); expect(offences(state)).toBe(2); run(state, .1, cruise(LIMIT * 3.1)); expect(offences(state)).toBe(3);
    // Slower and faster again within the same stretch adds nothing.
    run(state, 2, cruise(LIMIT * 1.7)); run(state, 2, cruise(LIMIT * 3.2)); expect(offences(state)).toBe(3);
  });
  it('speeding counts once past the grace time, then again after each repeat, and only well over the limit', () => {
    const legal = createPursuit('balanced'), speeding = createPursuit('balanced');
    run(legal, 120, cruise(LIMIT * 1.45));
    expect(offences(legal)).toBe(0);
    run(speeding, SPEEDING_GRACE_S - .1, cruise(LIMIT * 1.6));
    expect(offences(speeding)).toBe(0);
    run(speeding, .2, cruise(LIMIT * 1.6));
    expect(offences(speeding)).toBe(1); expect(speeding.wanted!.lastEvent).toBe('speeding');
    run(speeding, PURSUIT_PRESETS.balanced.repeatS - .5, cruise(LIMIT * 1.6));
    expect(offences(speeding)).toBe(1);
    run(speeding, 1, cruise(LIMIT * 1.6));
    expect(offences(speeding)).toBe(2);
  });

  it('no police below the threshold; at it one unit responds and the chase starts', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    run(state, SPEEDING_GRACE_S + PURSUIT_PRESETS.balanced.repeatS + .2, cruise(LIMIT * 1.6), clock);
    expect(offences(state)).toBe(2); expect(state.requestedGroundUnits).toBe(0); expect(state.stage).not.toBe('active');
    expect(wantedMessage(state)).toBe('Speeding: offence 2 of 3 before police respond.');
    expect(pursuitStatusLabel(state)).toMatch(/· 2\/3 OFFENCES$/);
    run(state, PURSUIT_PRESETS.balanced.repeatS, cruise(LIMIT * 1.6), clock);
    expect(offences(state)).toBe(3); expect(state.requestedGroundUnits).toBe(1);
    expect(state.heat).toBeGreaterThanOrEqual(25); expect(state.stage).toBe('active');
    expect(wantedMessage(state)).toBe('Speeding: 3 offences, 1 police unit after you.');
    expect(pursuitStatusLabel(state)).toBe('PURSUIT · LEVEL 1 · 1 UNIT');
  });

  it('a racing player on a 100 km/h road brings the police in about a minute and a half through the campaign', () => {
    const route: RouteMetadata = { id: 'synthetic-unit-fixture', hash: 'fixture-sha', lengthM: 1_000_000, availableLengthM: 1_000_000, complete: true, progressIsContinuous: true, region: 'Coastal British Columbia', roadSpeedMps: LIMIT };
    const campaign = createCampaign({ carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(v => v.id), seed: 7, mode: 'campaign' });
    campaign.traffic.density = 0;
    let chaseAtS: number | null = null, progressM = 0;
    for (let i = 0; i < 120 * 120 && chaseAtS === null; i++) {
      progressM += 45 * DT;
      stepCampaign(campaign, DT, { progressM, speedMps: 45, distanceDeltaM: 45 * DT, onRoad: true, damage: 0, energyFraction: 1 }, route);
      if (campaign.pursuit.requestedGroundUnits > 0) chaseAtS = campaign.elapsedS;
    }
    expect(chaseAtS).not.toBeNull();
    expect(chaseAtS!).toBeGreaterThan(90); expect(chaseAtS!).toBeLessThan(96);
  });

  it('free drive keeps no record', () => {
    const state = createPursuit('relentless'); state.wanted!.offences = 9;
    stepPursuit(state, DT, 0, cruise(80), false, LIMIT);
    expect(offences(state)).toBe(0); expect(state.requestedGroundUnits).toBe(0);
  });
});

describe('wanted level: more offences, more police', () => {
  it('adds a unit every offencesPerUnit offences past the threshold, up to the units of the last response level', () => {
    expect([0, 2, 3, 4, 5, 6, 7, 9, 20].map(n => wantedUnits('balanced', n))).toEqual([0, 0, 1, 1, 2, 2, 3, 4, 9]);
    expect([1, 2, 4, 6, 8, 10, 12, 30].map(n => wantedUnits('relentless', n))).toEqual([0, 1, 2, 3, 4, 5, 6, 12]);
    expect([3, 4, 7, 30].map(n => wantedUnits('relaxed', n))).toEqual([0, 1, 2, 6]);
    expect([1, 2, 3, 4, 6].map(wantedHeat)).toEqual([25, 40, 55, 70, 100]);
  });

  it('the requested units and pressure follow the offences on record', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    const counts: number[] = [];
    for (const record of [3, 5, 7, 9, 12]) {
      state.wanted!.offences = record; state.wanted!.total = record;
      run(state, .1, cruise(20, { seenByPolice: true }), clock);
      counts.push(state.requestedGroundUnits);
    }
    expect(counts).toEqual([1, 2, 4, 6, 9]); // Two cars more at each response level from the third on (police-tactics.ts).
    expect(state.helicopterRequested).toBe(true); expect(state.stage).toBe('intense');
  });

  it('one crash into a car is one offence, ramming a police car is two, a wall is none', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    for (let i = 0; i < 6; i++) run(state, DT, cruise(20, { collisionSeverity: .4, collisionWith: 'vehicle' }), clock);
    expect(offences(state)).toBe(1); expect(state.wanted!.lastEvent).toBe('collision');
    run(state, 4, cruise(20), clock);
    run(state, DT, cruise(20, { collisionSeverity: .5, collisionWith: 'object' }), clock);
    expect(offences(state)).toBe(1);
    run(state, DT, cruise(20, { collisionSeverity: .5, collisionWith: 'police' }), clock);
    expect(offences(state)).toBe(3); expect(state.wanted!.lastEvent).toBe('ramming-police');
    // A light brush does not count.
    run(state, 4, cruise(20), clock); run(state, DT, cruise(20, { collisionSeverity: .04, collisionWith: 'vehicle' }), clock);
    expect(offences(state)).toBe(3);
  });

  it('driving the wrong way and failing to stop count, after a grace time', () => {
    const state = createPursuit('balanced');
    run(state, 2.5, cruise(20, { wrongWay: true }));
    expect(offences(state)).toBe(0);
    run(state, 1, cruise(20, { wrongWay: true }));
    expect(offences(state)).toBe(1); expect(state.wanted!.lastEvent).toBe('wrong-way');
    run(state, 9, cruise(20, { failingToStop: true }));
    expect(offences(state)).toBe(2); expect(state.wanted!.lastEvent).toBe('evading');
    // Rolling backwards slowly is not wrong-way driving.
    const slow = createPursuit('balanced'); run(slow, 10, cruise(-5, { wrongWay: true }));
    expect(offences(slow)).toBe(0);
  });
});

describe('wanted level: cooling down', () => {
  it('losing the police after they have seen you ends the chase and clears most of the record', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    state.wanted!.offences = 7; state.wanted!.total = 7;
    run(state, 2, cruise(60, { seenByPolice: true }), clock);
    expect(state.requestedGroundUnits).toBe(4);
    // Out of sight while still fast: escaping by outrunning them is allowed.
    run(state, PURSUIT_PRESETS.balanced.escapeS - 1, cruise(60), clock);
    expect(state.requestedGroundUnits).toBeGreaterThan(0);
    run(state, 1.5, cruise(60), clock);
    expect(state.wanted!.lastEvent).toBe('escaped'); expect(wantedMessage(state)).toMatch(/lost the police/);
    expect(offences(state)).toBe(1); expect(state.wanted!.total).toBeGreaterThanOrEqual(7);
    expect(state.requestedGroundUnits).toBe(0); expect(state.heat).toBeLessThanOrEqual(20);
  });

  it('a chase does not end before the police have found you, unless they never do', () => {
    const state = createPursuit('balanced');
    state.wanted!.offences = 3; state.wanted!.total = 3;
    run(state, 100, cruise(30));
    expect(state.requestedGroundUnits).toBe(1);
    expect(state.wanted!.lastEvent).not.toBe('escaped');
    run(state, 25, cruise(30));
    expect(state.wanted!.lastEvent).toBe('escaped'); expect(state.requestedGroundUnits).toBe(0);
  });

  it('requires a fresh clean period after an unwitnessed at-fault collision', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    state.wanted!.offences = 1; state.wanted!.total = 1;
    const fade = PURSUIT_PRESETS.balanced.fadeS;
    run(state, fade - 1, cruise(25), clock);
    run(state, DT, cruise(20, { collisionSeverity: .3, collisionWith: 'object', witness: 'none' }), clock);
    run(state, 2, cruise(25), clock);
    expect(offences(state)).toBe(1);
    run(state, fade, cruise(25), clock);
    expect(offences(state)).toBe(0);
    state.wanted!.offences = 1;
    run(state, fade - 1, cruise(25), clock);
    run(state, DT, cruise(20, { collisionSeverity: .3, collisionWith: 'vehicle', witness: 'none', impactAtFault: false }), clock);
    run(state, 2, cruise(25), clock);
    expect(offences(state)).toBe(0);
  });
  it('outside a chase, clean driving out of sight forgives one offence per fade time', () => {
    const state = createPursuit('balanced'), clock = { t: 0 };
    state.wanted!.offences = 2; state.wanted!.total = 2;
    run(state, PURSUIT_PRESETS.balanced.fadeS + .1, cruise(25), clock);
    expect(offences(state)).toBe(1);
    run(state, PURSUIT_PRESETS.balanced.fadeS + .1, cruise(25), clock);
    expect(offences(state)).toBe(0); expect(state.wanted!.lastEvent).toBe('cleared'); expect(wantedMessage(state)).toBe('Offence record cleared.');
    // Speeding holds the record: nothing is forgiven while it goes on.
    state.wanted!.offences = 2;
    run(state, PURSUIT_PRESETS.balanced.fadeS + 10, cruise(LIMIT * 1.6), clock);
    expect(offences(state)).toBe(3); expect(state.requestedGroundUnits).toBe(1);
    // Nor during a chase: there the way out is losing the police.
    run(state, PURSUIT_PRESETS.balanced.fadeS + 10, cruise(25, { seenByPolice: true }), clock);
    expect(offences(state)).toBe(3);
  });
});

describe('wanted level saves', () => {
  const carId = VEHICLES[0]!.id;
  const snapshot = (): GameSnapshot => ({ schemaVersion: 1, releaseId: 'unit-fixture-build', datasetId: 'synthetic-world', routeHash: 'synthetic-hash', campaign: createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 42 }), vehicle: createVehicleState(carId), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' });
  it('accepts a record, a save from before the wanted level, and rejects a broken one', () => {
    const now = snapshot(); now.campaign.pursuit.wanted!.offences = 4; now.campaign.pursuit.wanted!.total = 6; now.campaign.pursuit.wanted!.speedingS = -40;
    expect(() => validateSnapshot(structuredClone(now))).not.toThrow();
    const old = snapshot(); delete old.campaign.pursuit.wanted;
    expect(() => validateSnapshot(old)).not.toThrow();
    const broken = snapshot(); broken.campaign.pursuit.wanted!.offences = 3; broken.campaign.pursuit.wanted!.total = 1;
    expect(() => validateSnapshot(broken)).toThrow(/wanted/);
    const kind = snapshot(); (kind.campaign.pursuit.wanted as unknown as Record<string, unknown>).lastEvent = 'jaywalking';
    expect(() => validateSnapshot(kind)).toThrow(/wanted/);
  });
  it('an old save picks the wanted level up on its next step', () => {
    const state = createPursuit('balanced'); delete state.wanted;
    stepPursuit(state, DT, 0, cruise(20), true, LIMIT);
    expect(state.wanted).toMatchObject({ offences: 0, total: 0 });
  });
});

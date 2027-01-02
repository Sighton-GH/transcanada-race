// G14.06: the result screen reports rank, elapsed time, distance, peak speed, energy, damage, retries and money.
import { describe, expect, it } from 'vitest';
import { createCampaign } from '../src/race/campaign';
import { formatRaceResult, formatRaceTime, summariseRace } from '../src/race/results';
import { VEHICLES } from '../src/vehicles';

const options = { carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(v => v.id), seed: 77, startUtcMs: Date.UTC(2026, 5, 21, 14) };

describe('race result summary', () => {
  it('reports every G14.06 field from the campaign ledger', () => {
    const state = createCampaign(options);
    state.status = 'finished'; state.finishRank = 3; state.finishTimeS = 3723.456; state.elapsedS = 3725;
    Object.assign(state.stats, { distanceM: 171_400, peakSpeedMps: 80, energyUsed: 812.6, collisions: 2, retries: 1 });
    state.wallet = { credits: 9_000, earned: 12_345.4, spent: 678.6, repairs: 2, cleanM: 0 };
    const summary = summariseRace(state, { damage: { structure: .184 }, destroyed: false });
    expect(summary).toMatchObject({ rank: 3, racers: 16, finishTimeS: 3723.456, collisions: 2, retries: 1, damagePercent: 18, earned: 12_345.4, spent: 678.6 });
    expect(summary.distanceKm).toBeCloseTo(171.4, 6);
    expect(summary.peakSpeedKmh).toBeCloseTo(288, 6);
    const text = formatRaceResult(summary);
    for (const part of ['Place 3/16', 'Time 1:02:03.46', 'Distance 171.4 km', 'Top speed 288 km/h', 'Energy used 813 MJ', 'Damage 18%', 'Collisions 2', 'Retries 1', 'Earned $12,345', 'Spent $678']) expect(text).toContain(part);
    // One figure a row: the paused result table splits each fact at the first number it finds, so a fact that
    // carries two of them gives the second one no label of its own.
    for (const part of text.split(' • ')) expect(part.match(/\$/g)?.length ?? 0, part).toBeLessThanOrEqual(1);
  });

  it('counts a destroyed car as full damage and omits damage when no car is supplied', () => {
    const state = createCampaign(options);
    expect(summariseRace(state, { damage: { structure: .4 }, destroyed: true }).damagePercent).toBe(100);
    const summary = summariseRace(state);
    expect(summary.damagePercent).toBeNull();
    expect(formatRaceResult(summary)).not.toContain('Damage');
  });

  it('reports the wallet totals the drive earned and spent, and zero for a save that has no wallet', () => {
    const fresh = createCampaign(options);
    expect(formatRaceResult(summariseRace(fresh))).toContain('Earned $0');
    expect(formatRaceResult(summariseRace(fresh))).toContain('Spent $0');
    const legacy = createCampaign(options); delete legacy.wallet;
    expect(formatRaceResult(summariseRace(legacy))).toContain('Earned $0');
    expect(formatRaceResult(summariseRace(legacy))).toContain('Spent $0');
    legacy.wallet = { credits: 1_380, earned: 1_500.9, spent: 120, repairs: 1, cleanM: 0 };
    const text = formatRaceResult(summariseRace(legacy));
    expect(text).toContain('Earned $1,500');
    expect(text).toContain('Spent $120');
    expect(text).not.toMatch(/Earned .*spent .*Earned/);
  });

  it('gives free drive no place and shows driving time instead of a finish time', () => {
    const state = createCampaign({ ...options, mode: 'free-drive' });
    state.elapsedS = 59.999;
    const text = formatRaceResult(summariseRace(state));
    expect(text).not.toContain('Place');
    expect(text).toContain('Driving time 1:00.00');
  });

  it('never prints non-finite or negative values', () => {
    const state = createCampaign(options);
    Object.assign(state.stats, { distanceM: Number.NaN, peakSpeedMps: -4, energyUsed: Number.POSITIVE_INFINITY });
    Object.assign(state.wallet!, { earned: Number.NaN, spent: -5 });
    const text = formatRaceResult(summariseRace(state, { damage: { structure: Number.NaN }, destroyed: false }));
    expect(text).not.toMatch(/NaN|Infinity|-\d/);
    expect(text).toContain('Earned $0');
    expect(text).toContain('Spent $0');
    expect(formatRaceTime(-3)).toBe('0:00.00');
    expect(formatRaceTime(3599.999)).toBe('1:00:00.00');
    expect(formatRaceTime(59.996)).toBe('1:00.00');
  });
});

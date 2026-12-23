import { describe, expect, it } from 'vitest';
import { deviceTrafficScale, hourShare, trafficPerKm } from '../src/ai/traffic-density';
import { createTraffic, DIVIDED_FREEWAY_LANES, stepTraffic, trySpawnTraffic, type TrafficEnvironment } from '../src/ai/traffic';
import { racePlaces, RACE_SECTIONS } from '../src/race/legs';

// How busy the road is, by place, hour and device; and that it stays that busy however fast the player drives. G09.
const env = (over: Partial<TrafficEnvironment> = {}): TrafficEnvironment => ({ playerProgressM: 100_000, routeLengthM: 900_000, availableLengthM: 900_000, lanes: DIVIDED_FREEWAY_LANES, visibleDistanceM: 700, perKm: 4, hour: 12, ...over });
/** Average number within the view after two minutes at a steady speed. */
function around(speedMps: number, over: Partial<TrafficEnvironment> = {}, density = .45): number {
  const state = createTraffic(11, { density, maxAgents: 32 }); let at = 100_000, sum = 0, n = 0;
  for (let i = 0; i < 180 * 30; i++) { at += speedMps / 30; stepTraffic(state, 1 / 30, env({ playerProgressM: at, playerSpeedMps: speedMps, ...over })); if (i > 90 * 30) { sum += state.agents.filter(a => Math.abs(a.progressM - at) < 700).length; n++; } }
  return sum / n;
}

describe('how busy the road is', () => {
  it('is busy across the Lower Mainland, thin in the open and busier near towns', () => {
    const kamloops = racePlaces(RACE_SECTIONS).find(p => /kamloops/i.test(p.name))!.startM;
    expect(trafficPerKm(20_000)).toBeGreaterThan(trafficPerKm(110_000)); expect(trafficPerKm(110_000)).toBeGreaterThan(trafficPerKm(230_000) * 2);
    expect(trafficPerKm(kamloops)).toBeGreaterThan(trafficPerKm(kamloops - 20_000) * 1.8);
    for (let s = 0; s < 943_000; s += 5000) { expect(trafficPerKm(s)).toBeGreaterThanOrEqual(1.2); expect(trafficPerKm(s)).toBeLessThanOrEqual(4.2); }
  });
  it('has two rush hours and a quiet night, without a jump at midnight', () => {
    expect(hourShare(7.5)).toBeGreaterThan(hourShare(12)); expect(hourShare(16.5)).toBeGreaterThan(hourShare(12)); expect(hourShare(3)).toBeLessThan(.3);
    expect(hourShare(23.999)).toBeCloseTo(hourShare(0), 2); expect(hourShare(-1)).toBeCloseTo(hourShare(23), 9); expect(hourShare(24)).toBeCloseTo(hourShare(0), 9);
  });
  it('gives a phone or a weak processor fewer cars, and a strong one more', () => {
    expect(deviceTrafficScale({ mobile: true, cores: 8 })).toBe(.6); expect(deviceTrafficScale({ mobile: false, cores: 4 })).toBe(.75);
    expect(deviceTrafficScale({ mobile: false })).toBe(1); expect(deviceTrafficScale({ mobile: false, cores: 28 })).toBe(1.2);
  });
  it('keeps the road about as full at 400 km/h as at 100', () => {
    const slow = around(28), fast = around(111); expect(slow).toBeGreaterThan(3); expect(fast).toBeGreaterThan(slow * .6); expect(fast).toBeLessThan(slow * 2.2);
    expect(around(111, { hour: 3 })).toBeLessThan(fast * .6); expect(around(28, {}, 0)).toBe(0);
  });
  it('brings nobody in within view, right in front of a racer, or beside one', () => {
    const state = createTraffic(5, { density: .45, maxAgents: 32 }), seen = new Set<string>(); let at = 100_000;
    for (let i = 0; i < 6000; i++) {
      at += 2; stepTraffic(state, 1 / 30, env({ playerProgressM: at, playerSpeedMps: 60 }));
      for (const a of state.agents) if (!seen.has(a.id)) { seen.add(a.id); expect(Math.abs(a.progressM - at)).toBeGreaterThan(700); }
    }
    expect(seen.size).toBeGreaterThan(10);
    const other = createTraffic(5), racer = { progressM: 101_000, speedMps: 80 }, lane = DIVIDED_FREEWAY_LANES[0]!, spot = (m: number) => trySpawnTraffic(other, lane, m, env({ keepClearOf: () => [racer] }));
    expect(spot(100_970)).toBeNull(); expect(spot(101_300)).toBeNull(); expect(spot(101_700)).not.toBeNull(); expect(spot(100_800)).not.toBeNull();
  });
});

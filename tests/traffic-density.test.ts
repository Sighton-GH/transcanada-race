import { describe, expect, it } from 'vitest';
import { deviceTrafficScale, hourShare, trafficPerKm } from '../src/ai/traffic-density';
import { createTraffic, fillRoad, DIVIDED_FREEWAY_LANES, stepTraffic, trySpawnTraffic, type TrafficEnvironment, type TrafficObstacle } from '../src/ai/traffic';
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
    for (let s = 0; s < 943_000; s += 5000) { expect(trafficPerKm(s)).toBeGreaterThanOrEqual(2); expect(trafficPerKm(s)).toBeLessThanOrEqual(32); }
  });

  it('preserves nearest bumper-gap ties and ignores other lanes or directions in the snapshot index', () => {
    const start = createTraffic(84923, { density: 0 });
    const lane = DIVIDED_FREEWAY_LANES[0]!;
    const car = trySpawnTraffic(start, lane, 100_000, env())!;
    car.speedMps = 20; car.lengthM = 4; car.desiredSpeedMps = 25;
    // Both leaders have a zero bumper gap, but the first one is slow.
    const slow = { progressM: 100_007, lane: 0, direction: 1 as const, lengthM: 10, speedMps: 0 };
    const fast = { progressM: 100_005, lane: 0, direction: 1 as const, lengthM: 6, speedMps: 20 };
    const distractors = [{ ...slow, progressM: 100_001, lane: 1 }, { ...fast, progressM: 100_001, direction: -1 as const }];
    const step = (obstacles: TrafficObstacle[], managed = false) => {
      const s = structuredClone(start);
      stepTraffic(s, 1 / 120, env({ obstacles, managedIds: managed ? new Set([car.id]) : undefined }));
      return s.agents[0]!;
    };
    expect(step([slow, fast, ...distractors])).toEqual(step([slow]));
    expect(step([fast, slow, ...distractors])).toEqual(step([fast]));
    expect(step([slow, fast]).speedMps).toBeLessThan(step([fast, slow]).speedMps);
    expect(step([slow, fast], true)).toEqual(car);
  });
  it('has two rush hours and a quiet night, without a jump at midnight', () => {
    expect(hourShare(7.5)).toBeGreaterThan(hourShare(12)); expect(hourShare(16.5)).toBeGreaterThan(hourShare(12)); expect(hourShare(3)).toBeLessThan(.3);
    expect(hourShare(23.999)).toBeCloseTo(hourShare(0), 2); expect(hourShare(-1)).toBeCloseTo(hourShare(23), 9); expect(hourShare(24)).toBeCloseTo(hourShare(0), 9);
  });
  it('gives a phone or a weak processor fewer cars, and a strong one more', () => {
    expect(deviceTrafficScale({ mobile: true, cores: 8 })).toBe(.4); expect(deviceTrafficScale({ mobile: false, cores: 4 })).toBe(.5);
    expect(deviceTrafficScale({ mobile: false })).toBe(.8); expect(deviceTrafficScale({ mobile: false, cores: 28 })).toBe(1);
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
  it('brings in no more vehicles than there are bodies for, with the racers round the player counted first', () => {
    const count = (racers: number) => { const state = createTraffic(3, { density: 1, maxAgents: 60 }), pack = Array.from({ length: racers }, (_, i) => ({ progressM: 100_000 + i * 5, speedMps: 1 })); let most = 0;
      for (let i = 0; i < 9000; i++) { stepTraffic(state, 1 / 30, env({ perKm: 12, playerSpeedMps: 1, keepClearOf: () => pack })); most = Math.max(most, state.agents.filter(a => Math.abs(a.progressM - 100_000) < 700).length); } return most; };
    const alone = count(0), crowded = count(15); expect(alone).toBeGreaterThan(20); expect(alone).toBeLessThanOrEqual(31); expect(crowded).toBeLessThanOrEqual(17); expect(crowded).toBeGreaterThan(5);
  });
  it('has traffic on both sides of the road when a drive begins, and still has at the speed of the traffic', () => {
    for (const speed of [0, 28, 60]) {
      const state = createTraffic(9, { maxAgents: 48 }), grid = Array.from({ length: 15 }, (_, i) => ({ progressM: 100_000 + i * 8, speedMps: 0 })), at0 = { playerProgressM: 100_000, perKm: 7 }; let at = 100_000;
      fillRoad(state, env({ ...at0, keepClearOf: speed ? undefined : () => grid }));
      const ahead = (direction: number) => state.agents.filter(a => a.direction === direction && a.progressM - at > 0 && a.progressM - at < 700).length;
      expect(ahead(1), `${speed}`).toBeGreaterThan(1); expect(ahead(-1), `${speed}`).toBeGreaterThan(1); expect(state.agents.length).toBeLessThanOrEqual(speed ? 29 : 14);
      // Nobody stands in the grid, or right beside the player.
      for (const a of state.agents) if (a.direction === 1) { expect(Math.abs(a.progressM - 100_000)).toBeGreaterThan(59); if (!speed) expect(a.progressM > 100_190 || a.progressM < 99_941).toBe(true); }
      const before = structuredClone(state); fillRoad(state, env(at0)); expect(state).toEqual(before);
      if (!speed) continue;
      let own = 0; for (let i = 0; i < 90 * 30; i++) { at += speed / 30; stepTraffic(state, 1 / 30, env({ playerProgressM: at, playerSpeedMps: speed, perKm: 7 })); own += ahead(1); } expect(own / 2700, `${speed}`).toBeGreaterThan(2);
    }
    const none = createTraffic(9, { density: 0 }); fillRoad(none, env()); expect(none.agents).toEqual([]);
  });
});

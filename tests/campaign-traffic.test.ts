import { describe, it, expect } from 'vitest';
import { createTraffic, trySpawnTraffic, stepTraffic, DEFAULT_TRAFFIC_LANES, TRAFFIC_OVER_LIMIT } from '../src/ai/traffic';
import type { TrafficEnvironment, TrafficState } from '../src/ai/traffic';
const environment: TrafficEnvironment = { playerProgressM: 1000, routeLengthM: 100_000, availableLengthM: 100_000, visibleDistanceM: 600, region: 'synthetic highway fixture', hour: 12, lanes: DEFAULT_TRAFFIC_LANES };
function run(state: TrafficState, seconds: number, env = environment): void {
  for (let i = 0; i < seconds * 120; i++) stepTraffic(state, 1 / 120, env);
}
describe('deterministic lane-directed civilian traffic', () => {
  it('spawns outside view and rejects overlapping cars or player obstacles', () => {
    const state = createTraffic(7); stepTraffic(state, 1 / 120, environment);
    expect(state.agents).toHaveLength(1);
    const car = state.agents[0]!;
    expect(Math.abs(car.progressM - environment.playerProgressM)).toBeGreaterThan(environment.visibleDistanceM!);
    const lane = DEFAULT_TRAFFIC_LANES.find(l => l.id === car.lane)!;
    expect(trySpawnTraffic(state, lane, car.progressM + 1, environment)).toBeNull();
    expect(trySpawnTraffic(state, lane, 5000, { ...environment, obstacles: [{ progressM: 5000, lane: lane.id, direction: lane.direction, speedMps: 0, lengthM: 5 }] })).toBeNull();
  });
  it('travels with the lane direction and consumes resources, at most 15% over the source lane limit', () => {
    const state = createTraffic(4, { density: 0 });
    const forward = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[0]!, 1200, environment)!;
    const reverse = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[1]!, 2000, environment)!;
    run(state, 10);
    expect(forward.progressM).toBeGreaterThan(1200); expect(reverse.progressM).toBeLessThan(2000);
    // Free-flowing highway drivers run a little over the posted limit (src/ai/traffic.ts), never more than 15% over.
    expect(forward.speedMps).toBeLessThanOrEqual(DEFAULT_TRAFFIC_LANES[0]!.speedLimitMps * TRAFFIC_OVER_LIMIT);
    expect(forward.fuelUsedL).toBeGreaterThan(0); expect(reverse.fuelUsedL).toBeGreaterThan(0);
    expect(forward.brakeLights).toBe(false);
  });
  it('brakes for a stopped vehicle and does not tunnel through its contact surface', () => {
    const state = createTraffic(19, { density: 0 }); const car = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[0]!, 1000, environment)!;
    car.speedMps = 20; car.desiredSpeedMps = 25;
    const env = { ...environment, obstacles: [{ progressM: 1090, lane: 0, direction: 1 as const, speedMps: 0, lengthM: 5 }] };
    run(state, 15, env);
    expect(car.progressM + car.lengthM / 2).toBeLessThanOrEqual(1087.5);
    expect(car.speedMps).toBeLessThan(.2); expect(car.damage).toBe(0); expect(car.brakeLights).toBe(true);
  });
  it('obeys a stop constraint and resumes after the signal clears', () => {
    const state = createTraffic(2, { density: 0 }); const car = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[0]!, 1000, environment)!;
    const stop = { ...environment, stops: [{ lane: 0, progressM: 1100, active: true }] };
    run(state, 18, stop); const stoppedAt = car.progressM;
    expect(car.progressM + car.lengthM * .5).toBeLessThanOrEqual(1100); expect(car.speedMps).toBeLessThan(.2);
    run(state, 5, { ...stop, stops: [{ lane: 0, progressM: 1100, active: false }] });
    expect(car.progressM).toBeGreaterThan(stoppedAt + 3);
  });
  it('serializes and restores population/seed without changing future traffic', () => {
    const a = createTraffic(10); run(a, 8); const b = structuredClone(a);
    run(a, 10); run(b, 10); expect(b).toEqual(a);
  });
  it('keeps agents and history bounded over an extended synthetic simulation', () => {
    const state = createTraffic(25, { density: 1, maxAgents: 8 }); run(state, 120);
    expect(state.agents.length).toBeLessThanOrEqual(8); expect(state.history.length).toBeLessThanOrEqual(64);
    expect(new Set(state.agents.map(v => v.id)).size).toBe(state.agents.length);
    expect(state.agents.every(v => v.history.length <= 8 && v.fuelL >= 0 && v.damage >= 0 && v.damage <= 1)).toBe(true);
  });
  it('rejects invalid source lane direction and bad geographic extents', () => {
    const state = createTraffic(1);
    expect(() => stepTraffic(state, 1 / 120, { ...environment, availableLengthM: Infinity })).toThrow(/extent/);
    expect(() => stepTraffic(state, 1 / 120, { ...environment, lanes: [{ id: 0, direction: 0 as 1, widthM: 3.6, speedLimitMps: 25 }] })).toThrow(/lane graph/);
  });
});

it('lets traffic drive away at both route ends without queuing', () => {
  for (const lane of DEFAULT_TRAFFIC_LANES.slice(0, 2)) {
    const state = createTraffic(4, { density: 0 }), env = { ...environment, playerProgressM: lane.direction > 0 ? 99900 : 100 };
    const car = trySpawnTraffic(state, lane, lane.direction > 0 ? 99960 : 40, env);
    expect(car).toBeTruthy();
    run(state, 15, env);
    expect(state.agents).toHaveLength(0);
  }
});

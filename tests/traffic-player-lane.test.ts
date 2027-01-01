import { describe, expect, it } from 'vitest';
import { createTraffic, DEFAULT_TRAFFIC_LANES, DIVIDED_FREEWAY_LANES, laneAtLateral, stepTraffic, trySpawnTraffic, type TrafficEnvironment } from '../src/ai/traffic';

/** The lane the player's car is in, so the abstract traffic treats it as the lead vehicle in that lane and not in lane 0 only. */
const env = (at: number, lane: number, speed = 0): TrafficEnvironment => ({
  playerProgressM: at, routeLengthM: 900_000, availableLengthM: 900_000, lanes: DIVIDED_FREEWAY_LANES,
  visibleDistanceM: 700, perKm: 2, hour: 12, playerSpeedMps: speed, bodies: 31, share: 1,
  obstacles: [{ progressM: at, lane, direction: 1, speedMps: speed, lengthM: 4.8 }],
});

describe('the player is an obstacle in the lane it is actually in', () => {
  it('picks the lane whose centre is nearest the car', () => {
    const centres = [1.8, 5.4];
    expect(laneAtLateral(DIVIDED_FREEWAY_LANES, centres, 1.5)).toBe(0);
    expect(laneAtLateral(DIVIDED_FREEWAY_LANES, centres, 5.2)).toBe(1);
    expect(laneAtLateral(DIVIDED_FREEWAY_LANES, centres, -2)).toBe(0);
    // A two-way road has one lane each way: there is nothing to choose.
    expect(laneAtLateral(DEFAULT_TRAFFIC_LANES, [1.8], 1.2)).toBe(0);
    expect(laneAtLateral(DEFAULT_TRAFFIC_LANES, [], 1.2)).toBe(0);
  });

  it('stops traffic in the passing lane behind a player standing there', () => {
    const state = createTraffic(11, { density: 0 }), lane = DIVIDED_FREEWAY_LANES[1]!;
    const car = trySpawnTraffic(state, lane, 100_000 - 120, env(100_000, 1))!;
    expect(car.lane).toBe(1);
    let closest = Infinity;
    for (let i = 0; i < 900; i++) {
      stepTraffic(state, 1 / 30, env(100_000, 1));
      closest = Math.min(closest, 100_000 - car.progressM);
    }
    // It brakes for the player rather than driving through the spot they stand on.
    expect(closest).toBeGreaterThan(0);
    expect(car.speedMps).toBeLessThan(1);
  }, 60_000);

  it('leaves a car in the other lane alone when the player is not in it', () => {
    const state = createTraffic(12, { density: 0 }), lane = DIVIDED_FREEWAY_LANES[1]!;
    const car = trySpawnTraffic(state, lane, 100_000 - 120, env(100_000, 0))!;
    expect(car.lane).toBe(1);
    for (let i = 0; i < 600; i++) stepTraffic(state, 1 / 30, env(100_000, 0));
    // The player is reported in lane 0, so this car carries on past the chainage the player stands at.
    expect(car.progressM).toBeGreaterThan(100_000 + 40);
  }, 60_000);
});

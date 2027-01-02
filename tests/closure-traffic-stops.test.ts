import { describe, expect, it } from 'vitest';
import { createTraffic, DEFAULT_TRAFFIC_LANES, DIVIDED_FREEWAY_LANES, stepTraffic, trySpawnTraffic, type TrafficEnvironment } from '../src/ai/traffic';
import { CLOSURE_DRIVING } from '../src/ai/lane-closures';
import { closureTrafficStops, TRAFFIC_STOP_REACH_M } from '../src/race/campaign';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import type { RoadScene } from '../src/world/road-scenes';

/** A scene as the closure layer reports it: one lane shut, on the side given. */
const scene = (closedFromM: number, side: 'left' | 'right', id: string) => ({
  id, kind: 'roadworks', look: 'widening', seed: 1, side, lanesClosed: 1, shared: false,
  signsFromM: closedFromM - 300, taperFromM: closedFromM - 40, closedFromM, closedToM: closedFromM + 60, endM: closedFromM + 60,
  postedKmh: 80, lineM: 1.8, outerM: 9.9, openLaneM: side === 'right' ? -1.8 : 1.8,
}) as unknown as RoadScene;
const metadata = (scenes: RoadScene[], lanes = DEFAULT_TRAFFIC_LANES) => ({ laneClosures: { scenes }, trafficLanes: lanes } as unknown as RouteMetadata);
const campaign = (progressM: number) => ({ progressM } as CampaignState);
const env = (at: number, stops: TrafficEnvironment['stops']): TrafficEnvironment => ({
  playerProgressM: at, routeLengthM: 900_000, availableLengthM: 900_000, lanes: DEFAULT_TRAFFIC_LANES,
  visibleDistanceM: 700, perKm: 4, hour: 12, playerSpeedMps: 0, bodies: 31, share: 1, stops,
});

describe('traffic without a body waits for a closure', () => {
  it('stops the lanes a scene shuts, and only those, within the reach', () => {
    const near = scene(100_500, 'right', 'near'), far = scene(300_000, 'right', 'far'), left = scene(100_600, 'left', 'left');
    // Two lanes our way, as a divided freeway has, so which side a scene shuts is visible in the lane numbers.
    const stops = closureTrafficStops(campaign(100_000), metadata([near, far, left], DIVIDED_FREEWAY_LANES))!;
    // Right lane shut at the near scene, left lane shut at the other; the far one is beyond the reach and says nothing.
    expect(stops).toEqual([
      { lane: 0, progressM: near.taperFromM - CLOSURE_DRIVING.ownWaitM, active: true },
      { lane: 1, progressM: left.taperFromM - CLOSURE_DRIVING.ownWaitM, active: true },
    ]);
    expect(TRAFFIC_STOP_REACH_M).toBeGreaterThan(700);
    expect(closureTrafficStops(campaign(100_000 + TRAFFIC_STOP_REACH_M + 1), metadata([near]))).toBeUndefined();
    expect(closureTrafficStops(campaign(100_000), metadata([]))).toBeUndefined();
  });

  it('brings a car in a shut lane to a stop before the line, and lets the open lane run', () => {
    const line = 100_470, stops: TrafficEnvironment['stops'] = [{ lane: 0, progressM: line, active: true }];
    const state = createTraffic(5, { density: 0 }), lane = DEFAULT_TRAFFIC_LANES[0]!;
    const car = trySpawnTraffic(state, lane, 100_400, env(100_000, stops))!;
    const open = createTraffic(6, { density: 0 }), other = trySpawnTraffic(open, lane, 100_400, env(100_000, undefined))!;
    let most = 0;
    for (let i = 0; i < 1800; i++) {
      stepTraffic(state, 1 / 30, env(100_000, stops)); stepTraffic(open, 1 / 30, env(100_000, undefined));
      most = Math.max(most, car.progressM);
    }
    // Its nose never crosses the line, and it is still standing there at the end.
    expect(most + car.lengthM / 2).toBeLessThanOrEqual(line + .01);
    expect(car.speedMps).toBeLessThan(.5);
    expect(car.stoppedS).toBeGreaterThan(10);
    // The same car with no stop at all drives on past the line.
    expect(other.progressM).toBeGreaterThan(line + 100);
  }, 60_000);

  it('stops nothing once the scene is behind the traffic', () => {
    const state = createTraffic(7, { density: 0 }), line = 100_470, stops: TrafficEnvironment['stops'] = [{ lane: 0, progressM: line, active: true }];
    const car = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[0]!, line + 50, env(100_000, stops))!;
    const before = car.progressM;
    for (let i = 0; i < 300; i++) stepTraffic(state, 1 / 30, env(100_000, stops));
    // Already past the line: the stop is behind it and must not hold it up.
    expect(car.progressM).toBeGreaterThan(before + 50);
  }, 60_000);
});

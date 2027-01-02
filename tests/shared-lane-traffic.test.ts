import { describe, expect, it } from 'vitest';
import { CLOSURE_DRIVING, LaneClosures, type ClosureRoadUser } from '../src/ai/lane-closures';
import { createTraffic, DEFAULT_TRAFFIC_LANES, stepTraffic, trySpawnTraffic, type TrafficEnvironment } from '../src/ai/traffic';
import { closureTrafficStops, TRAFFIC_STOP_BEHIND_M, TRAFFIC_STOP_REACH_M } from '../src/race/campaign';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import type { RoadScene } from '../src/world/road-scenes';
import type { WorldRoute } from '../src/world/route';

/**
 * The one open lane of a two-way closure, from the two sides that used to meet in it: the light that waves our side in while an
 * oncoming car is already on its way, and the oncoming traffic that has no body to obey a light at all. No game, no autopilot.
 */
const D = CLOSURE_DRIVING;
const scene = {
  id: 'gate', kind: 'roadworks', look: 'widening', seed: 1, side: 'right', lanesClosed: 1, shared: true,
  signsFromM: 563_700, taperFromM: 563_900, closedFromM: 563_940, closedToM: 564_000, endM: 564_000,
  postedKmh: 50, lineM: 1.8, outerM: 9.9, openLaneM: -1.8,
} as unknown as RoadScene;
const closures = () => { const c = new LaneClosures({} as WorldRoute); (c as unknown as { list: RoadScene[] }).list = [scene]; return c; };
const theirLine = scene.endM + D.oncomingWaitM, ourLine = scene.taperFromM - D.ownWaitM;
const at = (progressM: number, direction: 1 | -1, speedMps = 0): ClosureRoadUser => ({ progressM, speedMps, laneOffsetM: 0, direction, racing: false });
/** Traffic with no body in the world: it can ask for a turn, and it can never occupy the lane. */
const phantom = (progressM: number, direction: 1 | -1, speedMps = 0): ClosureRoadUser => ({ progressM, speedMps, laneOffsetM: 0, direction, racing: false, bodiless: true });

describe('the light sees a car that is already on its way in, not only one that is inside', () => {
  it('holds our side red for an oncoming car past its line and still moving', () => {
    const c = closures();
    // Thirty metres past its line, at 25 m/s: nothing can stop it now, so our side waits even though no body is in the stretch.
    c.updateTurns([at(theirLine - 30, -1, 25)], scene.closedFromM, 1);
    expect(c.signals(scene)).toEqual({ ours: false, theirs: true });
  });

  it('never gives our side a green while that car is still coming', () => {
    const c = closures(), users = () => [at(theirLine - 30, -1, 25), at(ourLine - 3, 1, 0)];
    let oursS = 0;
    for (let t = 1; t < 60; t += .1) { c.updateTurns(users(), scene.closedFromM, t); if (c.signals(scene).ours) oursS++; }
    expect(oursS).toBe(0);
  });

  it('still lets the two queues take turns, so nothing at a line is held for good', () => {
    const c = closures(), users = () => [at(theirLine, -1, 0), at(ourLine - 3, 1, 0)];
    let oursS = 0, theirsS = 0;
    for (let t = 1; t < 60; t += .1) { c.updateTurns(users(), scene.closedFromM, t); const go = c.signals(scene); if (go.ours) oursS++; if (go.theirs) theirsS++; }
    expect(oursS).toBeGreaterThan(0);
    expect(theirsS).toBeGreaterThan(0);
  });

  it('holds the oncoming side the same way for one of ours, and releases both once the car is out', () => {
    const c = closures();
    c.updateTurns([at(ourLine + 20, 1, 20)], scene.closedFromM, 1);
    expect(c.signals(scene)).toEqual({ ours: true, theirs: false });
    // Out the far end of the stretch, it holds nobody: the other direction is free again.
    c.updateTurns([at(scene.taperFromM - 60, -1, 25)], scene.closedFromM, 2);
    expect(c.signals(scene).ours).toBe(true);
  });
});

const stub = (theirsGreen: boolean) => ({ scenes: [scene], signals: () => ({ ours: !theirsGreen, theirs: theirsGreen }) }) as unknown as LaneClosures;
const route = (theirsGreen: boolean) => ({ laneClosures: stub(theirsGreen), trafficLanes: DEFAULT_TRAFFIC_LANES } as unknown as RouteMetadata);
const state = (progressM: number) => ({ progressM } as unknown as CampaignState);

describe('the traffic without a body waits for the light it cannot see', () => {
  it('queues the oncoming lane at its own line while the light is red for it, and only then', () => {
    const red = closureTrafficStops(state(scene.closedFromM), route(false))!;
    expect(red).toContainEqual({ lane: 0, progressM: ourLine, active: true });
    expect(red).toContainEqual({ lane: 1, progressM: theirLine, active: true });
    const green = closureTrafficStops(state(scene.closedFromM), route(true))!;
    expect(green).toContainEqual({ lane: 0, progressM: ourLine, active: true });
    expect(green.some(stop => stop.lane === 1)).toBe(false);
  });

  it('reaches a scene the player has just passed, for the cars queued behind him, and no further', () => {
    // Ahead of the player: 1,500 m keeps it, 2,500 m drops it.
    expect(closureTrafficStops(state(scene.closedFromM - TRAFFIC_STOP_REACH_M + 500), route(false))).not.toBeUndefined();
    expect(closureTrafficStops(state(scene.closedFromM - TRAFFIC_STOP_REACH_M - 500), route(false))).toBeUndefined();
    // Just passed: 300 m beyond keeps it for the cars queued behind, 600 m drops it.
    expect(closureTrafficStops(state(scene.closedFromM + TRAFFIC_STOP_BEHIND_M - 100), route(false))).not.toBeUndefined();
    expect(closureTrafficStops(state(scene.closedFromM + TRAFFIC_STOP_BEHIND_M + 200), route(false))).toBeUndefined();
  });

  const traffic = (stops?: TrafficEnvironment['stops']) => {
    const environment: TrafficEnvironment = {
      playerProgressM: scene.closedFromM, routeLengthM: 900_000, availableLengthM: 900_000, lanes: DEFAULT_TRAFFIC_LANES,
      visibleDistanceM: 700, perKm: 2, hour: 12, playerSpeedMps: 0, bodies: 31, share: 1, ...(stops ? { stops } : {}),
      obstacles: [{ progressM: scene.closedFromM + 20, lane: 0, direction: 1, speedMps: 0, lengthM: 4.6 }],
    };
    const state = createTraffic(7, { density: 0 }), car = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[1]!, scene.endM + 200, environment)!;
    for (let i = 0; i < 900; i++) stepTraffic(state, 1 / 30, environment);
    return car;
  };

  it('lets an oncoming car with no light drive past our car standing in the one lane', () => {
    // The abstract traffic brakes only for cars in its own lane id and direction, and the two directions never share one, so the
    // open lane's oncoming traffic has no reason to slow for ours. That is why the light, not the brakes, keeps them apart.
    const car = traffic();
    expect(car.progressM).toBeLessThan(scene.closedFromM + 20);
    expect(car.speedMps).toBeGreaterThan(10);
  });

  it('stops it short of the stretch when the stop for its red is supplied', () => {
    const car = traffic([{ lane: 1, progressM: theirLine, active: true }]);
    expect(car.progressM).toBeGreaterThan(scene.endM);
    expect(car.speedMps).toBeLessThan(1);
  });
});

describe('a car with no body asks for the turn without holding the lane', () => {
  it('a bodiless car parked in the stretch does not take the green from a body waiting on the other side', () => {
    const c = closures();
    c.updateTurns([phantom(scene.closedFromM + 20, -1), at(ourLine - 3, 1, 0)], scene.closedFromM, 1);
    expect(c.signals(scene)).toEqual({ ours: true, theirs: false });
  });

  it('the light still alternates with only bodiless users on both sides', () => {
    const c = closures(), users = () => [phantom(theirLine, -1), phantom(ourLine - 3, 1)];
    let oursS = 0, theirsS = 0;
    for (let t = 1; t < 60; t += .1) { c.updateTurns(users(), scene.closedFromM, t); const go = c.signals(scene); if (go.ours) oursS++; if (go.theirs) theirsS++; }
    expect(oursS).toBeGreaterThan(0);
    expect(theirsS).toBeGreaterThan(0);
  });
});

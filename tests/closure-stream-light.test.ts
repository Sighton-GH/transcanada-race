import { describe, expect, it } from 'vitest';
import { CLOSURE_DRIVING, LaneClosures, type ClosureRoadUser } from '../src/ai/lane-closures';
import { createTraffic, DEFAULT_TRAFFIC_LANES, stepTraffic, trySpawnTraffic, type TrafficEnvironment } from '../src/ai/traffic';
import { closureTrafficStops } from '../src/race/campaign';
import type { CampaignState, RouteMetadata } from '../src/race/types';
import type { RoadScene } from '../src/world/road-scenes';
import type { WorldRoute } from '../src/world/route';

/**
 * A stream, not one car: the case both closure failures had in common. Abstract oncoming traffic in the one open lane of a shared
 * closure has no body to obey a light, so the light can only keep the two directions apart if the stream actually stops at its own
 * line when the light goes red for it, and if a stream that keeps coming cannot hold the light on the side that can be told.
 *
 * What this does not model is promotion: in the game a car this close to the player has a body and reports its own occupancy, so
 * a stretch holding only body-less cars is a synthetic state. The properties here are the ones that must hold without that help.
 */
const D = CLOSURE_DRIVING;
const scene = {
  id: 'stream', kind: 'roadworks', look: 'widening', seed: 1, side: 'right', lanesClosed: 1, shared: true,
  signsFromM: 563_700, taperFromM: 563_900, closedFromM: 563_940, closedToM: 564_000, endM: 564_000,
  postedKmh: 50, lineM: 1.8, outerM: 9.9, openLaneM: -1.8,
} as unknown as RoadScene;
const theirLine = scene.endM + D.oncomingWaitM, ourLine = scene.taperFromM - D.ownWaitM;
const closures = () => { const c = new LaneClosures({} as WorldRoute); (c as unknown as { list: RoadScene[] }).list = [scene]; return c; };
const route = (c: LaneClosures) => ({ laneClosures: c, trafficLanes: DEFAULT_TRAFFIC_LANES } as unknown as RouteMetadata);
const stateAt = (progressM: number) => ({ progressM } as unknown as CampaignState);

/** Sixty seconds of an oncoming stream against the light, with the stops the campaign supplies. */
function stream() {
  const c = closures(), traffic = createTraffic(3, { density: 0 }), at = ourLine - 70;
  const environment = (stops: TrafficEnvironment['stops']): TrafficEnvironment => ({
    playerProgressM: at, routeLengthM: 900_000, availableLengthM: 900_000, lanes: DEFAULT_TRAFFIC_LANES,
    visibleDistanceM: 700, perKm: 2, hour: 12, playerSpeedMps: 0, bodies: 31, share: 1, stops,
    obstacles: [{ progressM: at, lane: 0, direction: 1, speedMps: 0, lengthM: 4.8 }],
  });
  const cars = Array.from({ length: 6 }, (_, i) => trySpawnTraffic(traffic, DEFAULT_TRAFFIC_LANES[1]!, theirLine + 40 + i * 80, environment(undefined))!).filter(Boolean);
  const previous = new Map(cars.map(car => [car.id, car.progressM]));
  let crossings = 0, crossedOnRed = 0, oursGreenS = 0, theirsGreenS = 0;
  for (let step = 0; step < 1800; step++) {
    const t = step / 30;
    // The traffic without a body is a road user for the turns, demand only: a car that cannot be told to stop cannot claim the lane.
    // Our side is a racer waiting at its own line, which is what puts the light on both-red while the stretch is occupied.
    c.updateTurns([...traffic.agents.filter(agent => agent.direction < 0).map(agent => ({ progressM: agent.progressM, speedMps: agent.speedMps, laneOffsetM: 0, direction: agent.direction, racing: false, bodiless: true })),
      { progressM: ourLine - 3, speedMps: 0, laneOffsetM: 1.8, direction: 1 as const, racing: true }], scene.closedFromM, t);
    const go = c.signals(scene);
    if (go.ours) oursGreenS++;
    if (go.theirs) theirsGreenS++;
    stepTraffic(traffic, 1 / 30, environment(closureTrafficStops(stateAt(at), route(c))));
    // A crossing is a car passing its own line between frames; it is on a red if the light was red for it at that frame.
    for (const car of cars) {
      const was = previous.get(car.id)!;
      if (was > theirLine && car.progressM <= theirLine) { crossings++; if (!go.theirs) crossedOnRed++; }
      previous.set(car.id, car.progressM);
    }
  }
  return { cars, crossings, crossedOnRed, oursGreenS, theirsGreenS };
}

describe('a stream of traffic without bodies at a shared closure', () => {
  it('stops at its own line when the light is red for it, and none of it crosses on a red', () => {
    const { crossings, crossedOnRed } = stream();
    // It does get through, so this is a stream that is served, not one parked for the whole minute.
    expect(crossings).toBeGreaterThan(0);
    expect(crossedOnRed).toBe(0);
  }, 60_000);

  it('cannot hold the light on our side: the turn comes back round while the stream runs', () => {
    // With a racer waiting at our line, the fix holds both sides red while a body is in the stretch, so our green comes in the
    // gaps between cars rather than in a fixed window. Both directions must still see one, or a side is being starved.
    const { oursGreenS, theirsGreenS } = stream();
    expect(oursGreenS).toBeGreaterThan(0);
    expect(theirsGreenS).toBeGreaterThan(0);
  }, 60_000);

  it('does not run a waiting racer\'s turn down while a body is still clearing the stretch', () => {
    const c = closures();
    const body = (progressM: number): ClosureRoadUser => ({ progressM, speedMps: 25, laneOffsetM: -1.8, direction: -1, racing: false });
    const queue = { progressM: theirLine, speedMps: 0, laneOffsetM: 0, direction: -1 as const, racing: false };
    const racer = { progressM: ourLine - 3, speedMps: 0, laneOffsetM: 1.8, direction: 1 as const, racing: true };
    c.updateTurns([queue], scene.closedFromM, 1);
    // Our racer waits at its line while an oncoming body is in the stretch for longer than one turn: both sides stay red.
    for (let t = 2; t < 24; t += .1) { c.updateTurns([body(scene.closedFromM + 20), queue, racer], scene.closedFromM, t); expect(c.signals(scene).ours).toBe(false); }
    // The body clears: the racer's turn has not been used up by the wait, so it gets the lane.
    c.updateTurns([queue, racer], scene.closedFromM, 25);
    expect(c.signals(scene)).toEqual({ ours: true, theirs: false });
  });
  it('gives a waiting racer the lane at once, and stops holding it after one turn', () => {
    const c = closures();
    const queue = { progressM: theirLine, speedMps: 0, laneOffsetM: 0, direction: -1 as const, racing: false };
    const racer = { progressM: ourLine - 3, speedMps: 0, laneOffsetM: 1.8, direction: 1 as const, racing: true };
    c.updateTurns([queue], scene.closedFromM, 1);
    expect(c.signals(scene)).toEqual({ ours: false, theirs: true });
    // A racer standing at the line takes the lane ahead of the queue, which is what f0e2fdc wanted.
    c.updateTurns([queue, racer], scene.closedFromM, 2);
    expect(c.signals(scene)).toEqual({ ours: true, theirs: false });
    // Bounded: a racer that never crosses does not keep the queue waiting for ever, and still gets its own turn back.
    let ours = 0, theirs = 0;
    for (let t = 2; t < 90; t += .1) { c.updateTurns([queue, racer], scene.closedFromM, t); const go = c.signals(scene); if (go.ours) ours++; if (go.theirs) theirs++; }
    expect(ours).toBeGreaterThan(0);
    expect(theirs).toBeGreaterThan(0);
  });
});

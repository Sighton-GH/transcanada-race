/**
 * Traffic lanes of the sections beyond Banff. Up to Banff a section is driven either as a divided freeway or as a
 * two-way road from end to end (traffic.ts, race-route.ts). Beyond it the road changes between the two, some of them
 * inside one section, and vehicles drive on through the change. So all these sections share one set of lanes,
 * with the same number for the same lane everywhere:
 *
 *   0 this direction's slow lane, 1 its passing lane, 2 the other direction's slow lane, 3 its passing lane.
 *
 * Where a vehicle of a lane is, sideways, comes from the road at its own chainage: the lanes of a divided road, the
 * other direction's on the mirrored carriageway across the median of that place; the two sides of the centre line
 * on a two-way road; and between the two the lanes of the opening (src/world/carriageway-opening.ts).
 */
import { carriagewayLayout, twoWayLaneCentres, twoWayLayout, undividedSection, openingSection } from '../world/carriageway';
import { openingOtherLanes, openingOtherLines, openingOwnLanes } from '../world/carriageway-opening';
import { medianAt, oppositeAt } from '../world/medians';
import type { WorldRoute } from '../world/route';
import { corridorAt } from '../world/section-corridor';
import type { TrafficLane } from './traffic';

export type LaneRoute = Pick<WorldRoute, 'id' | 'length' | 'sample' | 'dividedShare' | 'undividedAt' | 'twoWayAt' | 'hasOppositeCarriageway'>;

/** The sections up to Banff, which keep their own lane graphs. */
const FIRST_SECTIONS: ReadonlySet<string> = new Set(['hope', 'hope-cache-creek', 'cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff']);
export const beyondBanff = (legId: string): boolean => !FIRST_SECTIONS.has(legId);

/** Speeds around the posted limit on a divided road: the slow lane keeps below it, the passing lane above it (as on the Hope drive). */
const LANE_SPEED_STEP_MPS = 10 / 3.6;
/** The lanes of a section beyond Banff at its posted speed. */
export function sectionLanes(roadSpeedKmh: number): readonly TrafficLane[] {
  const v = roadSpeedKmh / 3.6;
  return [
    { id: 0, direction: 1, speedLimitMps: v - LANE_SPEED_STEP_MPS, widthM: 3.6 },
    { id: 1, direction: 1, speedLimitMps: v + LANE_SPEED_STEP_MPS, widthM: 3.6 },
    { id: 2, direction: -1, speedLimitMps: v - LANE_SPEED_STEP_MPS, widthM: 3.6, carriageway: 'opposite' },
    { id: 3, direction: -1, speedLimitMps: v + LANE_SPEED_STEP_MPS, widthM: 3.6, carriageway: 'opposite' },
  ];
}
/** The most anybody drives where the limit is `roadSpeedMps`: a car in the passing lane (desiredTrafficSpeedMps in traffic.ts). */
export const fastestTrafficMps = (roadSpeedMps: number): number => (roadSpeedMps + LANE_SPEED_STEP_MPS) * 1.12;
/** The other direction's lane of the two-way sections up to Banff, for a vehicle still on one while the player is past it. */
const TWO_WAY_ONCOMING: TrafficLane = { id: 1, direction: -1, speedLimitMps: 25, widthM: 3.6 };

/** Whether a chainage lies on a section beyond Banff. */
export function onSectionLanes(route: LaneRoute, chainageM: number): boolean {
  return corridorAt(route.id, Math.max(0, Math.min(route.length, chainageM))) !== undefined;
}

/** Lane centres at a chainage beyond Banff, slow lane first in each direction. */
export function sectionLaneCentres(route: LaneRoute, chainageM: number): { ours: number[]; theirs: number[] } {
  const width = route.sample(chainageM).width;
  if (route.undividedAt(chainageM)) { const two = twoWayLaneCentres(width); return { ours: two.ours, theirs: two.theirs }; }
  const share = route.dividedShare(chainageM);
  return { ours: openingOwnLanes(width, share), theirs: openingOtherLanes(width, medianAt(route.id, chainageM).gapM, share) };
}
/** Offset of one of the lanes at a chainage. A lane the road does not have there runs together with the one beside it. */
export function sectionLaneOffset(route: LaneRoute, lane: Pick<TrafficLane, 'id' | 'direction' | 'carriageway'>, chainageM: number): number {
  const { ours, theirs } = sectionLaneCentres(route, chainageM), centres = lane.direction > 0 ? ours : theirs;
  // Lane 1 with nothing said about its carriageway is the oncoming lane of a two-way section up to Banff.
  const passing = lane.id === 1 && lane.direction > 0 || lane.id === 3;
  return centres[passing ? Math.min(1, centres.length - 1) : 0]!;
}

/** This direction's side of the road: its lanes, the line on its left and the right-hand paved edge. */
export function sectionOwnSide(route: LaneRoute, chainageM: number): { centresM: number[]; leftM: number; pavedRightM: number } {
  const width = route.sample(chainageM).width, centresM = sectionLaneCentres(route, chainageM).ours;
  if (route.undividedAt(chainageM)) return { centresM, leftM: twoWayLayout(width).centreLineM, pavedRightM: undividedSection(width).pavedRightM };
  const share = route.dividedShare(chainageM), centre = twoWayLayout(width).centreLineM;
  return { centresM, leftM: centre + (carriagewayLayout(width).leftEdgeM - centre) * share, pavedRightM: openingSection(width, share).pavedRightM };
}
/** How far a vehicle of the other direction may stand to either side: its own pavement, never past its yellow line. */
export function sectionOtherLimits(route: LaneRoute, chainageM: number, widthM: number): [number, number] {
  const width = route.sample(chainageM).width;
  if (route.undividedAt(chainageM)) return [undividedSection(width).pavedLeftM + widthM / 2 + .3, twoWayLayout(width).centreLineM - widthM / 2 - .1];
  const share = route.dividedShare(chainageM), opposite = oppositeAt(route, chainageM, width), line = openingOtherLines(width, medianAt(route.id, chainageM).gapM, share).median;
  const inside = line - widthM / 2 - .1;
  // Until the median opens both directions share one pavement.
  return [opposite.pavedOuterM + widthM / 2 + .3, opposite.joined ? inside : Math.min(opposite.pavedInnerM - widthM / 2 - .3, inside)];
}

/** Room a passing lane needs beside the slow one before anybody drives in it. */
const FULL_LANE_M = 3;
/** Vehicles leave a passing lane that ends within this distance. */
export const PASSING_ENDS_M = 450;
/** Whether a direction has a passing lane of its own from a chainage on, for `aheadM` in its direction of travel. */
export function passingLaneOpen(route: LaneRoute, chainageM: number, direction: 1 | -1, aheadM = PASSING_ENDS_M): boolean {
  for (let d = 0; d <= aheadM; d += 90) {
    const s = chainageM + direction * d;
    if (s < 0 || s > route.length) break;
    // West of Banff the oncoming passing lane goes on where the other carriageway is drawn; this direction's side has one lane.
    if (!onSectionLanes(route, s)) { if (direction > 0 || !route.hasOppositeCarriageway(s)) return false; continue; }
    const { ours, theirs } = sectionLaneCentres(route, s), centres = direction > 0 ? ours : theirs;
    if (centres.length < 2 || Math.abs(centres[1]! - centres[0]!) < FULL_LANE_M) return false;
  }
  return true;
}

/**
 * The lane new traffic takes at a place instead of `lane`, or null where it has none. Up to Banff a lane is what its
 * section's graph says. Beyond, a passing lane counts only where the road has one, two-way road is driven at the
 * posted speed, and nobody comes towards a player who is still on a two-way section before Banff: those vehicles would
 * have to cross from their own carriageway onto the two-way one at the join.
 */
export function trafficLaneAt(route: LaneRoute, lanes: readonly TrafficLane[], lane: TrafficLane, progressM: number, roadSpeedMps?: number): TrafficLane | null {
  const at = Math.max(0, Math.min(route.length, progressM));
  if (!onSectionLanes(route, at)) {
    if (lane.direction < 0) return lane.carriageway === 'opposite' && !route.hasOppositeCarriageway(at) ? null : lane;
    // Behind a player past Banff: the last section before it is driven as a two-way road, with one lane this way.
    return lane.id > 0 && route.twoWayAt(at) && corridorNear(route, at) ? lanes.find(item => item.id === 0) ?? null : lane;
  }
  if (lane.direction < 0 && lane.carriageway !== 'opposite') return null;
  if ((lane.id === 1 || lane.id === 3) && passingLaneOpen(route, at, lane.direction)) return lane;
  const slow = lanes.find(item => item.direction === lane.direction && item.carriageway === lane.carriageway && (item.id === 0 || item.id === 2)) ?? lane;
  return route.undividedAt(at) && roadSpeedMps !== undefined ? { ...slow, speedLimitMps: roadSpeedMps } : slow;
}

/** The lane of a vehicle the player's own section has no such lane for, near the border at Banff: the one of the section the vehicle is on. */
export function borderLane(route: LaneRoute, progressM: number, laneId: number, direction: 1 | -1, roadSpeedMps: number): TrafficLane | undefined {
  if (!onSectionLanes(route, progressM) && direction < 0 && laneId === 1) return TWO_WAY_ONCOMING;
  return corridorNear(route, progressM) ? sectionLanes(roadSpeedMps * 3.6).find(lane => lane.id === laneId && lane.direction === direction) : undefined;
}
/** Whether a section beyond Banff is within reach of a place (vehicles are retired farther from the player than this). */
const NEAR_M = 6000;
export function corridorNear(route: LaneRoute, progressM: number): boolean {
  return onSectionLanes(route, progressM) || onSectionLanes(route, progressM + NEAR_M);
}

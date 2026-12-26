/**
 * The race as one stage over the joined race route (src/world/race-world.ts): the route
 * metadata of the section the player is on, and how saves of the separate Horseshoe Bay to
 * Hope drive carry over to it.
 */
import { beyondBanff, sectionLanes, trafficLaneAt } from '../ai/section-lanes';
import { DIVIDED_FREEWAY_LANES, type TrafficLane } from '../ai/traffic';
import type { CampaignState, RouteMetadata } from '../race';
import { raceFinish, raceSectionAt, racePlaces, RACE_SECTIONS, type RaceLeg, type RaceSection } from '../race/legs';
import { OLDER_ROUTE_HASHES } from '../race/older-routes';
import type { GameSnapshot } from '../storage';
import type { VehicleState } from '../vehicles';
import { rigidFrame } from '../world/drive-frame';
import { LocalFrame, type Geodetic, type RigidFrameTransform } from '../world/geodesy';
import type { WorldRoute } from '../world/route';

/** Browser save store of the one-stage race. */
export const RACE_SAVE_STORE = 'transcanada-race-saves-v2';
/** Where the Horseshoe Bay to Hope drive kept its saves before the stages were joined. */
export const HOPE_DRIVE_SAVE_STORE = 'transcanada-race-handoff-pilot-saves';

/** The two lanes of a two-way leg at its typical posted limit (modelled). */
export function twoWayLanes(leg: Pick<RaceLeg, 'roadSpeedKmh'>): readonly TrafficLane[] {
  const speed = leg.roadSpeedKmh / 3.6;
  return [{ id: 0, direction: 1, speedLimitMps: speed, widthM: 3.6 }, { id: 1, direction: -1, speedLimitMps: speed, widthM: 3.6 }];
}

/**
 * Route metadata on the section at `progressM`: its region, posted speed and lane model (the
 * divided freeway to Hope, the two-way highway beyond), with every place checkpoint and story
 * chapter of the whole race.
 */
export function raceMetadata(base: RouteMetadata, progressM: number, sections: readonly RaceSection[] = RACE_SECTIONS): RouteMetadata {
  const section = raceSectionAt(progressM, sections), leg = section.leg;
  const chapters = sections.filter(s => s.leg.chapter).map(s => ({ id: s.leg.chapter!, startM: Math.max(1, s.startM + 1) }));
  return {
    ...base, region: leg.region, roadSpeedMps: leg.roadSpeedKmh / 3.6, finishM: raceFinish(sections).chainageM,
    placeCheckpoints: racePlaces(sections).map(place => ({ id: place.id, name: place.name, startM: place.startM })),
    ...(chapters.length ? { chapters } : {}),
    trafficLanes: beyondBanff(leg.id) ? sectionLanes(leg.roadSpeedKmh) : leg.road === 'two-way' ? twoWayLanes(leg) : DIVIDED_FREEWAY_LANES,
    // Up to Banff every rival goes by the player's section, as before; beyond, by its own.
    roadSpeedAt: at => { const own = raceSectionAt(at, sections).leg; return beyondBanff(own.id) ? own.roadSpeedKmh / 3.6 : undefined; },
  };
}
/** Adds where traffic of the section's lanes can drive on this route (it changes along the sections beyond Banff). */
export function withTrafficLanes(metadata: RouteMetadata, route: WorldRoute): RouteMetadata {
  return { ...metadata, trafficLaneAt: (lane, at) => trafficLaneAt(route, metadata.trafficLanes ?? [], lane, at, metadata.roadSpeedMps) };
}

function moveVehicle(vehicle: VehicleState, transform: RigidFrameTransform): void {
  vehicle.position = transform.point(vehicle.position);
  if (vehicle.rotation) vehicle.rotation = { ...transform.rotation(vehicle.rotation) };
  if (vehicle.angularVelocity) vehicle.angularVelocity = transform.direction(vehicle.angularVelocity);
  const forward = transform.direction({ x: Math.sin(vehicle.heading), y: 0, z: Math.cos(vehicle.heading) });
  vehicle.heading = Math.atan2(forward.x, forward.z);
}

type SavedDrive = Omit<GameSnapshot<VehicleState>, 'recovery'>;
type SavedDriveWithRecovery = SavedDrive & { recovery?: SavedDrive };
/** A run that was over where the road used to end carries on from there: the finish line has moved on. */
function reopen(c: CampaignState): void {
  for (const rival of c.rivals) {
    if (rival.status === 'finished') rival.status = 'racing';
    rival.finishTimeS = null;
  }
  // A free drive ends as `coverage-end`, paused; a race as `finale`, then `finished`.
  if (c.status === 'coverage-end') c.paused = false;
  if (c.status === 'finale' || c.status === 'finished' || c.status === 'coverage-end') { c.status = 'racing'; c.finishTimeS = null; c.finishRank = null; }
}

/**
 * A save of the Horseshoe Bay to Hope drive, as a save of the one-stage race: the same chainage
 * (the Hope package starts the race route), its cars moved from the Hope package's frame into
 * the race route's. A run that had already finished at Hope carries on from Water Avenue.
 */
export function migrateHopeSave<T extends SavedDriveWithRecovery>(snapshot: T, hope: { id: string; origin: Geodetic }, race: { route: WorldRoute; routeHash: string }): T {
  const out = structuredClone(snapshot);
  const transform = new LocalFrame(hope.origin).transformTo(rigidFrame(race.route.frame));
  const convert = (item: SavedDrive) => {
    if (item.datasetId !== hope.id) throw new Error('Not a save of the Horseshoe Bay to Hope drive');
    item.datasetId = race.route.id; item.routeHash = race.routeHash;
    const c: CampaignState = item.campaign;
    c.datasetId = c.datasetId === null ? null : race.route.id; c.routeHash = c.routeHash === null ? null : race.routeHash;
    moveVehicle(item.vehicle, transform);
    for (const rival of c.rivals) moveVehicle(rival.vehicle, transform);
    reopen(c);
    item.globalPosition = race.route.frame.toGlobal(item.vehicle.position);
  };
  convert(out);
  if (out.recovery) convert(out.recovery);
  return out;
}

/** A race save made before the route gained sections names an earlier identity of the road: bring it up to date. A run
 * that had finished there (its rivals, and its recovery checkpoint too) carries on along the new road. */
export function adoptRouteHash<T extends SavedDriveWithRecovery>(snapshot: T, current: string, older: readonly string[] = OLDER_ROUTE_HASHES): T {
  const known = (hash: string | null) => hash === null || hash === current || older.includes(hash);
  const drives = (of: T) => [of, of.recovery].filter((v): v is SavedDrive => !!v);
  for (const item of drives(snapshot)) {
    if (!known(item.routeHash) || !known(item.campaign.routeHash)) throw new Error('This save is from another version of the race route');
  }
  const out = structuredClone(snapshot);
  for (const item of drives(out)) {
    if (item.routeHash !== current) reopen(item.campaign);
    item.routeHash = current;
    if (item.campaign.routeHash !== null) item.campaign.routeHash = current;
  }
  return out;
}
